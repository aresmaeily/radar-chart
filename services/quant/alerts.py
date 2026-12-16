"""Server-side alert engine (D8): deterministic evaluation on CLOSED bars.

Semantics (aligned with the web panel's pinned client semantics):
* an alert fires on a CROSSING between bar i-1 and bar i, never on a level that
  was already beyond the threshold when the alert was armed — only bars with
  time > ``armed_at`` can fire;
* each (rule, bar) fires at most once: idempotency key = sha256(rule_id|bar_time),
  and evaluation is incremental (``last_evaluated_time``), so re-evaluating the
  same bars never duplicates events;
* ``trigger="once"`` disables the rule after its first event; ``"every"``
  re-arms after ``cooldown_bars`` bars (suppressions are audited);
* ``expires_at`` (ms) expires the rule; bars after it never fire;
* a forming (unclosed) last bar is excluded when ``forming_last`` is set.
Kinds: price cross, indicator cross (vs level, close, or another indicator
output), channel break/enter (numeric or indicator bounds), % move over a
lookback (edge-triggered).
Delivery: in-app inbox only. Any external channel is recorded as
``blocked_by_gate`` while EXTERNAL_NOTIFICATIONS_ENABLED=0 and as
``not_implemented`` otherwise (no provider is admitted). No network I/O here.
State: in-memory, optionally persisted as JSON under the runtime data dir.
"""

from __future__ import annotations

import hashlib
import math
import json
import threading
from pathlib import Path
from typing import Any, Callable

from services.quant.strategies import StrategyError

KINDS = ("price", "indicator", "channel", "pct_move")
DIRECTIONS = ("up", "down", "any")
EXTERNAL_CHANNELS = ("telegram", "email", "sms", "webhook", "push")
MAX_RULES = 500


class AlertError(StrategyError):
    pass


def _sha(*parts: Any) -> str:
    return hashlib.sha256("|".join(str(p) for p in parts).encode()).hexdigest()


def _ind_ref(x: Any, what: str) -> dict:
    if not isinstance(x, dict) or not isinstance(x.get("id"), str):
        raise AlertError("INVALID_INPUT", f"{what} must be {{id, params, output}}")
    return {"id": x["id"], "params": dict(x.get("params") or {}), "output": x.get("output")}


def validate_rule(spec: dict) -> dict:
    kind = spec.get("kind")
    if kind not in KINDS:
        raise AlertError("INVALID_INPUT", f"kind must be one of {KINDS}")
    p = dict(spec.get("params") or {})
    d = p.get("direction", "any")
    if d not in DIRECTIONS:
        raise AlertError("INVALID_INPUT", f"direction must be one of {DIRECTIONS}")
    def num(v: Any, name: str) -> float:
        # DEF-W3-004: a level must be a real, finite number (None, bools, NaN and +-Infinity are refused -> 422)
        if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v):
            return v
        raise AlertError("INVALID_INPUT", f"{name} must be a finite number")

    if kind == "price":
        p = {"level": num(p.get("level"), "level"), "direction": d}
    elif kind == "indicator":
        q = {"indicator": _ind_ref(p.get("indicator"), "indicator"), "direction": d}
        if "level" in p:
            q["level"] = num(p["level"], "level")
        elif p.get("other") == "close":
            q["other"] = "close"
        elif "other" in p:
            q["other"] = _ind_ref(p["other"], "other")
        else:
            raise AlertError("INVALID_INPUT", "indicator alert needs 'level', 'other': 'close', or 'other': {indicator}")
        p = q
    elif kind == "channel":
        ev = p.get("event", "any")
        if ev not in ("break_up", "break_down", "enter", "any"):
            raise AlertError("INVALID_INPUT", "event must be break_up|break_down|enter|any")
        bound = lambda v, n: num(v, n) if isinstance(v, (int, float)) and not isinstance(v, bool) else _ind_ref(v, n)  # noqa: E731
        p = {"upper": bound(p.get("upper"), "upper"), "lower": bound(p.get("lower"), "lower"), "event": ev}
    else:
        pct, lb = p.get("pct"), p.get("lookback", 1)
        if not isinstance(pct, (int, float)) or isinstance(pct, bool) or not math.isfinite(pct) or pct <= 0 or not isinstance(lb, int) or not 1 <= lb <= 500:
            raise AlertError("PARAM_OUT_OF_BOUNDS", "pct_move needs pct > 0 and integer lookback 1..500")
        p = {"pct": float(pct), "lookback": lb, "direction": d}
    trig = spec.get("trigger", "once")
    if trig not in ("once", "every"):
        raise AlertError("INVALID_INPUT", "trigger must be once|every")
    cd = spec.get("cooldown_bars", 0)
    if not isinstance(cd, int) or not 0 <= cd <= 10_000:
        raise AlertError("PARAM_OUT_OF_BOUNDS", "cooldown_bars must be 0..10000")
    channels = list(spec.get("channels") or ["in_app"])
    bad = [c for c in channels if c != "in_app" and c not in EXTERNAL_CHANNELS]
    if bad:
        raise AlertError("INVALID_INPUT", f"unknown channels {bad}")
    return {"kind": kind, "params": p, "trigger": trig, "cooldown_bars": cd, "channels": channels,
            "instrument": str(spec.get("instrument") or ""), "timeframe": str(spec.get("timeframe") or "1D"),
            "expires_at": spec.get("expires_at"), "armed_at": spec.get("armed_at"), "note": str(spec.get("note") or "")[:500]}


def _jobs_for(rule: dict) -> list[dict]:
    p = rule["params"]
    refs = [x for x in (p.get("indicator"), p.get("other"), p.get("upper"), p.get("lower")) if isinstance(x, dict)]
    return [{"id": r["id"], "params": r["params"]} for r in refs]


def _series(ref: Any, bars: list[dict], computed: dict) -> list:
    if ref == "close":
        return [b["close"] for b in bars]
    if isinstance(ref, (int, float)):
        return [float(ref)] * len(bars)
    out = computed[_sha(ref["id"], json.dumps(ref["params"], sort_keys=True))]
    name = ref.get("output") or next(iter(out))
    if name not in out or not isinstance(out[name], list):
        raise AlertError("INVALID_INPUT", f"indicator {ref['id']} has no series output {name!r}; outputs: {list(out)}")
    return out[name]


def _crossed(a, b, i, direction):
    if i < 1 or None in (a[i], b[i], a[i - 1], b[i - 1]):
        return None
    up = a[i - 1] <= b[i - 1] and a[i] > b[i]
    dn = a[i - 1] >= b[i - 1] and a[i] < b[i]
    if direction == "up":
        return "cross_up" if up else None
    if direction == "down":
        return "cross_down" if dn else None
    return "cross_up" if up else ("cross_down" if dn else None)


def condition_at(rule: dict, bars: list[dict], i: int, computed: dict) -> tuple[str | None, dict]:
    p = rule["params"]
    close = [b["close"] for b in bars]
    k = rule["kind"]
    if k == "price":
        lv = _series(p["level"], bars, computed)
        return _crossed(close, lv, i, p["direction"]), {"close": close[i], "prev_close": close[i - 1] if i else None, "level": p["level"]}
    if k == "indicator":
        a = _series(p["indicator"], bars, computed)
        b = _series(p.get("level", p.get("other")), bars, computed)
        return _crossed(a, b, i, p["direction"]), {"value": a[i], "prev_value": a[i - 1] if i else None, "against": b[i]}
    if k == "channel":
        up, lo = _series(p["upper"], bars, computed), _series(p["lower"], bars, computed)
        if i < 1 or None in (up[i], lo[i], up[i - 1], lo[i - 1]):
            return None, {}
        ev = None
        inside_prev = lo[i - 1] <= close[i - 1] <= up[i - 1]
        inside = lo[i] <= close[i] <= up[i]
        if close[i - 1] <= up[i - 1] and close[i] > up[i]:
            ev = "break_up"
        elif close[i - 1] >= lo[i - 1] and close[i] < lo[i]:
            ev = "break_down"
        elif inside and not inside_prev:
            ev = "enter"
        if p["event"] != "any" and ev != p["event"]:
            ev = None
        return ev, {"close": close[i], "upper": up[i], "lower": lo[i]}
    lb = p["lookback"]

    def move(j):
        return None if j - lb < 0 else (close[j] / close[j - lb] - 1) * 100

    def hit(m):
        return m is not None and ((p["direction"] in ("up", "any") and m >= p["pct"]) or (p["direction"] in ("down", "any") and m <= -p["pct"]))

    m, mp = move(i), move(i - 1) if i >= 1 else None
    return ("pct_move" if hit(m) and not hit(mp) else None), {"move_pct": m, "lookback": lb}


class AlertEngine:
    def __init__(self, gates: Callable[[], Any], persist_path: Path | None = None) -> None:
        self._gates = gates
        self._lock = threading.Lock()
        self.rules: dict[str, dict] = {}
        self.inbox: list[dict] = []
        self._seen: set[str] = set()
        self._seq = 0
        self.persist_path = persist_path
        self._load()

    # -------------------------------------------------------- persistence (runtime data dir only)
    def _load(self) -> None:
        if self.persist_path and self.persist_path.exists():
            d = json.loads(self.persist_path.read_text(encoding="utf-8"))
            self.rules, self.inbox, self._seq = d.get("rules", {}), d.get("inbox", []), d.get("seq", 0)
            self._seen = {e["idempotency_key"] for e in self.inbox}

    def _save(self) -> None:
        if self.persist_path:
            tmp = self.persist_path.with_suffix(".tmp")
            tmp.write_text(json.dumps({"rules": self.rules, "inbox": self.inbox[-5000:], "seq": self._seq}, ensure_ascii=False), encoding="utf-8")
            tmp.replace(self.persist_path)

    # -------------------------------------------------------- CRUD
    def create(self, spec: dict, actor: str = "user") -> dict:
        rule = validate_rule(spec)
        with self._lock:
            if len(self.rules) >= MAX_RULES:
                raise AlertError("RANGE_TOO_LARGE", f"at most {MAX_RULES} alert rules")
            self._seq += 1
            rid = "al-" + _sha(self._seq, json.dumps(rule, sort_keys=True))[:12]
            rule |= {"id": rid, "status": "active", "last_evaluated_time": None, "last_fired_index_time": None, "fired_count": 0,
                     "history": [{"action": "created", "actor": actor}]}
            self.rules[rid] = rule
            self._save()
            return rule

    def delete(self, rid: str) -> bool:
        with self._lock:
            ok = self.rules.pop(rid, None) is not None
            self._save()
            return ok

    # -------------------------------------------------------- evaluation
    def evaluate(self, rid: str, bars: list[dict], provider, *, forming_last: bool = False) -> list[dict]:
        rule = self.rules.get(rid)
        if rule is None:
            raise AlertError("NOT_FOUND", f"no alert {rid!r}")
        closed = bars[:-1] if forming_last else bars
        if rule["status"] != "active" or len(closed) < 2:
            return []
        if rule["armed_at"] is None:
            # Armed on the last closed bar at first evaluation: nothing already beyond can fire.
            with self._lock:
                rule["armed_at"] = closed[-1]["time"]
                rule["last_evaluated_time"] = closed[-1]["time"]
                rule["history"].append({"action": "armed", "bar_time": closed[-1]["time"]})
                self._save()
            return []
        jobs = _jobs_for(rule)
        computed = {}
        if jobs:
            for j, out in zip(jobs, provider(closed, jobs)):
                computed[_sha(j["id"], json.dumps(j["params"], sort_keys=True))] = out
        gates = self._gates()
        external_open = bool(getattr(gates, "external_notifications", False))
        events = []
        with self._lock:
            start_after = max(x for x in (rule["armed_at"], rule["last_evaluated_time"]) if x is not None)
            last_fire_i = None
            times = [b["time"] for b in closed]
            if rule["last_fired_index_time"] is not None and rule["last_fired_index_time"] in times:
                last_fire_i = times.index(rule["last_fired_index_time"])
            for i in range(1, len(closed)):
                t = closed[i]["time"]
                if t <= start_after:
                    continue
                if rule["expires_at"] is not None and t > rule["expires_at"]:
                    rule["status"] = "expired"
                    rule["history"].append({"action": "expired", "bar_time": t})
                    break
                ev, evidence = condition_at(rule, closed, i, computed)
                if ev is None:
                    continue
                if last_fire_i is not None and i - last_fire_i <= rule["cooldown_bars"]:
                    rule["history"].append({"action": "suppressed_cooldown", "bar_time": t})
                    continue
                key = _sha(rid, t, ev)
                if key in self._seen:
                    continue
                delivery = [{"channel": "in_app", "state": "delivered"}] + [
                    {"channel": c, "state": "not_implemented" if external_open else "blocked_by_gate", "gate": "EXTERNAL_NOTIFICATIONS_ENABLED"}
                    for c in rule["channels"] if c != "in_app"]
                event = {"alert_id": rid, "event": ev, "bar_time": t, "bar_index": i, "instrument": rule["instrument"], "evidence": evidence,
                         "idempotency_key": key, "delivery": delivery, "trust": "SYNTHETIC_OR_PAPER",
                         "message_fa": _message_fa(rule, ev, evidence)}
                self._seen.add(key)
                self.inbox.append(event)
                events.append(event)
                rule["fired_count"] += 1
                rule["last_fired_index_time"] = t
                last_fire_i = i
                rule["history"].append({"action": "fired", "bar_time": t, "event": ev, "idempotency_key": key})
                if rule["trigger"] == "once":
                    rule["status"] = "fired"
                    break
            rule["last_evaluated_time"] = max(rule["last_evaluated_time"] or 0, closed[-1]["time"]) if rule["status"] == "active" else rule["last_evaluated_time"]
            rule["history"] = rule["history"][-200:]
            self._save()
        return events


def _message_fa(rule: dict, ev: str, evidence: dict) -> str:
    names = {"cross_up": "عبور به بالا", "cross_down": "عبور به پایین", "break_up": "شکست سقف کانال", "break_down": "شکست کف کانال",
             "enter": "ورود به کانال", "pct_move": "حرکت درصدی"}
    kind = {"price": "قیمت", "indicator": "اندیکاتور", "channel": "کانال", "pct_move": "تغییر درصدی"}[rule["kind"]]
    return f"هشدار {kind} {rule['instrument']}: {names.get(ev, ev)}"
