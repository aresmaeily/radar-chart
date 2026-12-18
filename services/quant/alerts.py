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
Kind ``mtf`` (D15): a multi-timeframe condition (legs on the rule's base
timeframe and on coarser ones, combined AND/OR) evaluated by chart-core
``evaluateMtfCondition`` through the engine (closed-bucket-only alignment;
a higher bucket is usable only after it closes). It fires on the bar where the
combined condition turns true (edge). The engine's alignment rows are
re-checked here; a row that would use an unclosed bucket is refused
(``LOOKAHEAD``) and audited instead of firing.
Lifecycle (``lifecycle``): created -> armed -> triggered -> acknowledged, with
expired / disabled as terminal states; illegal transitions are refused
(``LIFECYCLE_REFUSED``) and recorded. ``status`` keeps the wave-2 values
(active / fired / expired / disabled) for older clients.
Audit: an append-only, hash-chained log (seq, at, actor, action, alert id,
detail, prev_hash, hash) of every create / arm / trigger / suppress / expire /
acknowledge / disable / delete AND every refusal; ``verify_audit`` re-walks
the chain. Never truncated.
Evaluation is transactional: work happens on a copy and is committed (rule,
inbox, idempotency keys, audit) and persisted atomically at the end, so a
crash mid-evaluate leaves the previous state intact and a restart from the
persisted file never double-fires. Every event carries provenance (data
source, dataset hash, verified=False, trust SYNTHETIC_OR_PAPER, MTF bucket
identities).
Delivery: in-app inbox only. Any external channel is recorded as
``blocked_by_gate`` while EXTERNAL_NOTIFICATIONS_ENABLED=0 and as
``not_implemented`` otherwise (no provider is admitted). No network I/O here.
State: in-memory, optionally persisted as JSON under the runtime data dir.
"""

from __future__ import annotations

import copy
import hashlib
import math
import json
import shutil
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from services.quant.strategies import StrategyError

KINDS = ("price", "indicator", "channel", "pct_move", "mtf")
MTF_OPS = (">", "<", ">=", "<=", "cross_up", "cross_down")
MTF_MAX_LEGS = 6
LIFECYCLES = ("created", "armed", "triggered", "acknowledged", "expired", "disabled")
TRANSITIONS = {
    "created": {"armed", "expired", "disabled"},
    "armed": {"triggered", "expired", "disabled"},
    "triggered": {"acknowledged", "disabled"},
    "acknowledged": set(),
    "expired": set(),
    "disabled": set(),
}
ENGINE_TAG = "radar-quant/alerts@2"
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
    elif kind == "mtf":
        p = _validate_mtf(p, str(spec.get("timeframe") or "1D"), num)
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


def _validate_mtf(p: dict, base: str, num) -> dict:
    logic = p.get("logic", "all")
    if logic not in ("all", "any"):
        raise AlertError("INVALID_INPUT", "mtf logic must be 'all' or 'any'")
    legs = p.get("legs")
    if not isinstance(legs, list) or not 1 <= len(legs) <= MTF_MAX_LEGS:
        raise AlertError("INVALID_INPUT", f"mtf legs must be a list of 1..{MTF_MAX_LEGS} conditions")

    def operand(x: Any, what: str) -> Any:
        if x == "close" or (isinstance(x, dict) and x.get("kind") == "close"):
            return "close"
        if isinstance(x, dict) and x.get("kind") == "level":
            return num(x.get("value"), what)
        if isinstance(x, (int, float)) and not isinstance(x, bool):
            return num(x, what)
        if isinstance(x, dict) and isinstance(x.get("id"), str):
            return {"kind": "indicator", **_ind_ref(x, what)}
        raise AlertError("INVALID_INPUT", f"{what} must be 'close', a finite number or {{kind:'indicator', id, params}}")

    out = []
    for k, leg in enumerate(legs):
        if not isinstance(leg, dict):
            raise AlertError("INVALID_INPUT", f"mtf leg {k} must be an object")
        tf = str(leg.get("timeframe") or base)
        if len(tf) > 12:
            raise AlertError("INVALID_INPUT", f"mtf leg {k}: timeframe too long")
        if leg.get("op") not in MTF_OPS:
            raise AlertError("INVALID_INPUT", f"mtf leg {k}: op must be one of {MTF_OPS}")
        left, right = operand(leg.get("left"), f"leg {k} left"), operand(leg.get("right"), f"leg {k} right")
        if not isinstance(left, (str, dict)) and not isinstance(right, (str, dict)):
            raise AlertError("INVALID_INPUT", f"mtf leg {k}: comparing two constants is not a condition")
        out.append({"timeframe": tf, "left": left, "op": leg["op"], "right": right})
    return {"logic": logic, "legs": out, "calendar_id": p.get("calendar_id") if isinstance(p.get("calendar_id"), str) else None}


def mtf_condition_spec(rule: dict) -> dict:
    """The chart-core condition shape for an mtf rule (base = the rule's timeframe)."""
    return {"base": rule["timeframe"], "logic": rule["params"]["logic"], "legs": rule["params"]["legs"]}


def condition_hash(rule: dict) -> str:
    return _sha(rule["kind"], rule["instrument"], rule["timeframe"], json.dumps(rule["params"], sort_keys=True))


def _jobs_for(rule: dict) -> list[dict]:
    if rule["kind"] == "mtf":
        return []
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


def _mtf_check_row(row: dict, i: int) -> None:
    """Independent re-check of the engine's alignment: a higher bucket is usable only after it closes."""
    if row.get("index") != i:
        raise AlertError("LOOKAHEAD", f"mtf row misaligned at bar {i}")
    for leg in row.get("legs", []):
        if leg.get("higherIndex") is None:
            continue
        if leg["higherEnd"] > leg["availableAt"] or leg["higherBaseRange"][1] > i:
            raise AlertError("LOOKAHEAD", f"look-ahead refused at bar {i}: {leg['timeframe']} bucket ends {leg['higherEnd']} after it is available ({leg['availableAt']})")


def condition_at(rule: dict, bars: list[dict], i: int, computed: dict) -> tuple[str | None, dict]:
    p = rule["params"]
    if rule["kind"] == "mtf":
        rows = computed["__mtf__"]["rows"]
        _mtf_check_row(rows[i], i)
        if i >= 1:
            _mtf_check_row(rows[i - 1], i - 1)
        cur, prev = rows[i]["ok"], rows[i - 1]["ok"] if i >= 1 else None
        legs = [{k: v for k, v in leg.items()} for leg in rows[i]["legs"]]
        return ("mtf_condition_met" if cur is True and prev is not True and i >= 1 else None), {"logic": p["logic"], "legs": legs}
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


def _status_for(lifecycle: str) -> str:
    return {"created": "active", "armed": "active", "triggered": "fired", "acknowledged": "fired", "expired": "expired", "disabled": "disabled"}[lifecycle]


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


class AlertEngine:
    """Rules + inbox + append-only audit; persisted as one JSON document (atomic replace, previous copy kept as .bak).

    ``clock`` returns the ISO timestamp stamped on audit records (injectable for tests).
    ``fault`` is a test-only hook ``fault(stage, info)`` called at ``"event"`` (after each
    event is computed, before commit), ``"before_commit"`` and ``"mid_save"`` (temp file
    written, not yet renamed) so crash/recovery can be exercised deterministically.
    """

    def __init__(self, gates: Callable[[], Any], persist_path: Path | None = None, *, clock: Callable[[], str] = _utc_now,
                 fault: Callable[[str, Any], None] | None = None) -> None:
        self._gates = gates
        self._lock = threading.RLock()
        self.rules: dict[str, dict] = {}
        self.inbox: list[dict] = []
        self.audit: list[dict] = []
        self._seen: set[str] = set()
        self._seq = 0
        self.persist_path = persist_path
        self.clock = clock
        self.fault = fault
        self.recovered_from: str | None = None
        self._load()

    # -------------------------------------------------------- persistence (runtime data dir only)
    def _read(self, path: Path) -> dict:
        d = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(d, dict) or not isinstance(d.get("rules", {}), dict):
            raise ValueError("not an alert state document")
        return d

    def _load(self) -> None:
        if not self.persist_path:
            return
        bak = self.persist_path.with_suffix(".bak")
        d = None
        if self.persist_path.exists():
            try:
                d = self._read(self.persist_path)
            except (ValueError, OSError) as exc:
                if bak.exists():
                    try:
                        d = self._read(bak)
                        self.recovered_from = f"backup ({type(exc).__name__} in primary state file)"
                    except (ValueError, OSError):
                        d = None
                if d is None:
                    # Refuse to start rather than silently wiping every rule and the audit trail.
                    raise AlertError("ENGINE_ERROR", f"alert state file is corrupt and no valid backup exists: {self.persist_path}") from exc
        if d is None:
            return
        self.rules, self.inbox, self._seq = d.get("rules", {}), d.get("inbox", []), d.get("seq", 0)
        self.audit = d.get("audit", [])
        self._seen = set(d.get("seen", [])) | {e["idempotency_key"] for e in self.inbox}
        for r in self.rules.values():  # wave-2 state files had no lifecycle
            r.setdefault("lifecycle", {"active": "armed" if r.get("armed_at") is not None else "created", "fired": "triggered",
                                       "expired": "expired", "disabled": "disabled"}.get(r.get("status"), "created"))
        ok = self.verify_audit()
        if not ok["ok"]:
            raise AlertError("ENGINE_ERROR", f"alert audit chain broken at seq {ok['first_bad_seq']}; refusing to continue on tampered state")
        if self.recovered_from:
            self._audit_append(self.audit, "system", "state_recovered", None, {"from": self.recovered_from})
            self._save()

    def _save(self) -> None:
        if not self.persist_path:
            return
        tmp = self.persist_path.with_suffix(".tmp")
        doc = {"rules": self.rules, "inbox": self.inbox[-5000:], "seq": self._seq, "audit": self.audit, "seen": sorted(self._seen),
               "engine": ENGINE_TAG}
        tmp.write_text(json.dumps(doc, ensure_ascii=False), encoding="utf-8")
        if self.fault:
            self.fault("mid_save", tmp)
        if self.persist_path.exists():
            shutil.copyfile(self.persist_path, self.persist_path.with_suffix(".bak"))
        tmp.replace(self.persist_path)

    # -------------------------------------------------------- audit (append-only, hash-chained)
    def _audit_append(self, log: list[dict], actor: str, action: str, alert_id: str | None, detail: dict | None = None) -> dict:
        prev = log[-1]["hash"] if log else "0" * 64
        rec = {"seq": (log[-1]["seq"] + 1) if log else 1, "at": self.clock(), "actor": str(actor or "unknown"), "action": action,
               "alert_id": alert_id, "detail": detail or {}, "prev_hash": prev}
        rec["hash"] = hashlib.sha256((prev + json.dumps({k: v for k, v in rec.items() if k != "hash"}, sort_keys=True, ensure_ascii=False)).encode()).hexdigest()
        log.append(rec)
        return rec

    def verify_audit(self) -> dict:
        prev = "0" * 64
        for n, rec in enumerate(self.audit, start=1):
            body = {k: v for k, v in rec.items() if k != "hash"}
            h = hashlib.sha256((prev + json.dumps(body, sort_keys=True, ensure_ascii=False)).encode()).hexdigest()
            if rec.get("seq") != n or rec.get("prev_hash") != prev or rec.get("hash") != h:
                return {"ok": False, "first_bad_seq": n, "records": len(self.audit)}
            prev = h
        return {"ok": True, "first_bad_seq": None, "records": len(self.audit), "head": prev}

    def record_refusal(self, actor: str, operation: str, code: str, message: str, alert_id: str | None = None) -> dict:
        with self._lock:
            rec = self._audit_append(self.audit, actor, "refused", alert_id, {"operation": operation, "code": code, "message": str(message)[:300]})
            self._save()
            return rec

    def audit_for(self, alert_id: str | None = None, limit: int = 500) -> list[dict]:
        recs = [r for r in self.audit if alert_id is None or r["alert_id"] == alert_id]
        return recs[-max(1, min(limit, 5000)):]

    @staticmethod
    def _move(rule: dict, to: str) -> None:
        frm = rule["lifecycle"]
        if to not in TRANSITIONS[frm]:
            raise AlertError("LIFECYCLE_REFUSED", f"alert {rule['id']} cannot go from {frm} to {to}")
        rule["lifecycle"] = to
        rule["status"] = _status_for(to)

    # -------------------------------------------------------- CRUD + lifecycle
    def create(self, spec: dict, actor: str = "user") -> dict:
        try:
            rule = validate_rule(spec)
        except AlertError as exc:
            self.record_refusal(actor, "create", exc.code, str(exc))
            raise
        with self._lock:
            if len(self.rules) >= MAX_RULES:
                self._audit_append(self.audit, actor, "refused", None, {"operation": "create", "code": "RANGE_TOO_LARGE"})
                self._save()
                raise AlertError("RANGE_TOO_LARGE", f"at most {MAX_RULES} alert rules")
            self._seq += 1
            rid = "al-" + _sha(self._seq, json.dumps(rule, sort_keys=True))[:12]
            rule |= {"id": rid, "status": "active", "lifecycle": "created", "last_evaluated_time": None, "last_fired_index_time": None,
                     "fired_count": 0, "condition_hash": condition_hash(rule), "history": [{"action": "created", "actor": actor}]}
            self._audit_append(self.audit, actor, "created", rid, {"kind": rule["kind"], "instrument": rule["instrument"], "timeframe": rule["timeframe"],
                                                                   "condition_hash": rule["condition_hash"]})
            if rule["armed_at"] is not None:
                self._move(rule, "armed")
                rule["history"].append({"action": "armed", "bar_time": rule["armed_at"]})
                self._audit_append(self.audit, actor, "armed", rid, {"bar_time": rule["armed_at"], "how": "armed_at given at creation"})
            self.rules[rid] = rule
            self._save()
            return rule

    def delete(self, rid: str, actor: str = "user") -> bool:
        with self._lock:
            ok = self.rules.pop(rid, None) is not None
            if ok:
                self._audit_append(self.audit, actor, "deleted", rid)
            else:
                self._audit_append(self.audit, actor, "refused", rid, {"operation": "delete", "code": "NOT_FOUND"})
            self._save()
            return ok

    def _transition(self, rid: str, to: str, actor: str, operation: str) -> dict:
        with self._lock:
            rule = self.rules.get(rid)
            if rule is None:
                self._audit_append(self.audit, actor, "refused", rid, {"operation": operation, "code": "NOT_FOUND"})
                self._save()
                raise AlertError("NOT_FOUND", f"no alert {rid!r}")
            try:
                self._move(rule, to)
            except AlertError as exc:
                self._audit_append(self.audit, actor, "refused", rid, {"operation": operation, "code": exc.code, "from": rule["lifecycle"], "to": to})
                self._save()
                raise
            acked = 0
            if to == "acknowledged":
                for e in self.inbox:
                    if e["alert_id"] == rid and not e.get("acknowledged_at"):
                        e["acknowledged_at"], e["acknowledged_by"] = self.clock(), actor
                        acked += 1
            rule["history"].append({"action": to, "actor": actor})
            rule["history"] = rule["history"][-200:]
            self._audit_append(self.audit, actor, to, rid, {"events_acknowledged": acked} if to == "acknowledged" else {})
            self._save()
            return rule

    def acknowledge(self, rid: str, actor: str = "user") -> dict:
        """triggered -> acknowledged. For a ``trigger="every"`` rule that stays armed, acknowledges its events only."""
        with self._lock:
            rule = self.rules.get(rid)
            if rule is not None and rule["lifecycle"] == "armed" and rule["trigger"] == "every" and rule["fired_count"] > 0:
                acked = 0
                for e in self.inbox:
                    if e["alert_id"] == rid and not e.get("acknowledged_at"):
                        e["acknowledged_at"], e["acknowledged_by"] = self.clock(), actor
                        acked += 1
                self._audit_append(self.audit, actor, "events_acknowledged", rid, {"events_acknowledged": acked, "lifecycle": "armed"})
                self._save()
                return rule
        return self._transition(rid, "acknowledged", actor, "acknowledge")

    def disable(self, rid: str, actor: str = "user") -> dict:
        return self._transition(rid, "disabled", actor, "disable")

    # -------------------------------------------------------- evaluation (transactional)
    def evaluate(self, rid: str, bars: list[dict], provider, *, forming_last: bool = False, mtf_provider: Callable[[list[dict], dict, str | None], dict] | None = None,
                 data_source: str = "caller_bars", actor: str = "system") -> list[dict]:
        rule0 = self.rules.get(rid)
        if rule0 is None:
            self.record_refusal(actor, "evaluate", "NOT_FOUND", f"no alert {rid!r}", rid)
            raise AlertError("NOT_FOUND", f"no alert {rid!r}")
        closed = bars[:-1] if forming_last else bars
        if rule0["status"] != "active":
            self.record_refusal(actor, "evaluate", "LIFECYCLE_REFUSED", f"alert is {rule0['lifecycle']}; only created/armed alerts evaluate", rid)
            return []
        if len(closed) < 2:
            return []
        rule = copy.deepcopy(rule0)
        audit = copy.deepcopy(self.audit[-1:])  # chain head only; new records appended after it
        head_len = len(audit)
        if rule["armed_at"] is None:
            # Armed on the last closed bar at first evaluation: nothing already beyond can fire.
            rule["armed_at"] = closed[-1]["time"]
            rule["last_evaluated_time"] = closed[-1]["time"]
            self._move(rule, "armed")
            rule["history"].append({"action": "armed", "bar_time": closed[-1]["time"]})
            self._audit_append(audit, actor, "armed", rid, {"bar_time": closed[-1]["time"], "how": "last closed bar at first evaluation"})
            self._commit(rule, [], audit[head_len:])
            return []
        computed: dict = {}
        if rule["kind"] == "mtf":
            if mtf_provider is None:
                raise AlertError("ENGINE_UNAVAILABLE", "mtf alerts need the chart-core engine (alerts.mtf)")
            try:
                res = mtf_provider(closed, mtf_condition_spec(rule), rule["params"].get("calendar_id"))
            except StrategyError as exc:
                self.record_refusal(actor, "evaluate", exc.code, str(exc), rid)
                raise
            if len(res.get("rows", [])) != len(closed):
                self.record_refusal(actor, "evaluate", "ENGINE_ERROR", "mtf rows do not align with the bars", rid)
                raise AlertError("ENGINE_ERROR", "mtf rows do not align with the bars")
            computed["__mtf__"] = res
        jobs = _jobs_for(rule)
        if jobs:
            for j, out in zip(jobs, provider(closed, jobs)):
                computed[_sha(j["id"], json.dumps(j["params"], sort_keys=True))] = out
        gates = self._gates()
        external_open = bool(getattr(gates, "external_notifications", False))
        live_open = bool(getattr(gates, "live_market_data", False))
        dataset_hash = _sha(*[(b["time"], b.get("open"), b.get("high"), b.get("low"), b["close"], b.get("volume", 0)) for b in closed])
        provenance_base = {
            "data_source": data_source, "dataset_hash": dataset_hash, "bars_evaluated": len(closed), "forming_last_excluded": bool(forming_last),
            # verified=False => SYNTHETIC_OR_PAPER. No path here can mark data verified: there is no admitted live source.
            "verified": False, "live_market_data_gate": live_open, "trust": "SYNTHETIC_OR_PAPER", "engine": ENGINE_TAG,
            "condition_hash": rule["condition_hash"] if "condition_hash" in rule else condition_hash(rule),
        }
        if rule["kind"] == "mtf":
            provenance_base["mtf"] = computed["__mtf__"].get("provenance")
        events: list[dict] = []
        start_after = max(x for x in (rule["armed_at"], rule["last_evaluated_time"]) if x is not None)
        last_fire_i = None
        times = [b["time"] for b in closed]
        if rule["last_fired_index_time"] is not None and rule["last_fired_index_time"] in times:
            last_fire_i = times.index(rule["last_fired_index_time"])
        seen_now: set[str] = set()
        try:
            for i in range(1, len(closed)):
                t = closed[i]["time"]
                if t <= start_after:
                    continue
                if rule["expires_at"] is not None and t > rule["expires_at"]:
                    self._move(rule, "expired")
                    rule["history"].append({"action": "expired", "bar_time": t})
                    self._audit_append(audit, actor, "expired", rid, {"bar_time": t})
                    break
                ev, evidence = condition_at(rule, closed, i, computed)
                if ev is None:
                    continue
                key = _sha(rid, provenance_base["condition_hash"], t, ev) if rule["kind"] == "mtf" else _sha(rid, t, ev)
                if key in self._seen or key in seen_now:
                    self._audit_append(audit, actor, "deduplicated", rid, {"bar_time": t, "idempotency_key": key})
                    continue
                if last_fire_i is not None and i - last_fire_i <= rule["cooldown_bars"]:
                    rule["history"].append({"action": "suppressed_cooldown", "bar_time": t})
                    self._audit_append(audit, actor, "suppressed_cooldown", rid, {"bar_time": t, "event": ev})
                    continue
                delivery = [{"channel": "in_app", "state": "delivered"}] + [
                    {"channel": c, "state": "not_implemented" if external_open else "blocked_by_gate", "gate": "EXTERNAL_NOTIFICATIONS_ENABLED"}
                    for c in rule["channels"] if c != "in_app"]
                event = {"alert_id": rid, "event": ev, "bar_time": t, "bar_index": i, "instrument": rule["instrument"], "timeframe": rule["timeframe"],
                         "evidence": evidence, "idempotency_key": key, "delivery": delivery, "trust": "SYNTHETIC_OR_PAPER", "verified": False,
                         "provenance": provenance_base, "message_fa": _message_fa(rule, ev, evidence)}
                seen_now.add(key)
                events.append(event)
                rule["fired_count"] += 1
                rule["last_fired_index_time"] = t
                last_fire_i = i
                rule["history"].append({"action": "fired", "bar_time": t, "event": ev, "idempotency_key": key})
                self._audit_append(audit, actor, "triggered", rid, {"bar_time": t, "event": ev, "idempotency_key": key, "dataset_hash": dataset_hash})
                if self.fault:
                    self.fault("event", event)
                if rule["trigger"] == "once":
                    self._move(rule, "triggered")
                    break
        except AlertError as exc:
            if exc.code == "LOOKAHEAD":
                self.record_refusal(actor, "evaluate", "LOOKAHEAD", str(exc), rid)
            raise
        if rule["status"] == "active":
            rule["last_evaluated_time"] = max(rule["last_evaluated_time"] or 0, closed[-1]["time"])
        rule["history"] = rule["history"][-200:]
        if self.fault:
            self.fault("before_commit", rid)
        self._commit(rule, events, audit[head_len:])
        return events

    def _commit(self, rule: dict, events: list[dict], new_audit: list[dict]) -> None:
        """Apply one evaluation atomically: in memory only if the persisted write succeeded."""
        with self._lock:
            rid = rule["id"]
            if rid not in self.rules:
                raise AlertError("NOT_FOUND", f"alert {rid!r} was deleted during evaluation")
            head = self.audit[-1]["hash"] if self.audit else "0" * 64
            if new_audit and new_audit[0]["prev_hash"] != head:
                # Another writer appended meanwhile: re-chain our records on the current head (same content, new links).
                pending = [(r["actor"], r["action"], r["alert_id"], r["detail"]) for r in new_audit]
                new_audit = []
                tmp = copy.deepcopy(self.audit[-1:])
                for a in pending:
                    new_audit.append(self._audit_append(tmp, *a))
            old = (self.rules[rid], list(self.inbox), set(self._seen), list(self.audit))
            self.rules[rid] = rule
            self.inbox.extend(events)
            self._seen.update(e["idempotency_key"] for e in events)
            self.audit.extend(new_audit)
            try:
                self._save()
            except BaseException:
                self.rules[rid], self.inbox, self._seen, self.audit = old[0], old[1], old[2], old[3]
                raise


def _message_fa(rule: dict, ev: str, evidence: dict) -> str:
    names = {"cross_up": "عبور به بالا", "cross_down": "عبور به پایین", "break_up": "شکست سقف کانال", "break_down": "شکست کف کانال",
             "enter": "ورود به کانال", "pct_move": "حرکت درصدی"}
    names["mtf_condition_met"] = "شرط چند-تایم‌فریمی برقرار شد"
    kind = {"price": "قیمت", "indicator": "اندیکاتور", "channel": "کانال", "pct_move": "تغییر درصدی", "mtf": "چند-تایم‌فریمی"}[rule["kind"]]
    return f"هشدار {kind} {rule['instrument']}: {names.get(ev, ev)}"
