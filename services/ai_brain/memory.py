"""AI-3 research memory: episodic (append-only, hash-chained SQLite), semantic
(versioned, curated), and prediction registration with outcome maturation.

Separation (directive D17):

* Run Context — current execution state: ``governor.RunContext`` (in memory).
* Episodic Memory — immutable research evidence: ``EpisodicStore``. One SQLite
  table, append-only by construction: ``BEFORE UPDATE`` / ``BEFORE DELETE``
  triggers abort, and every row carries ``chain_hash = sha256(prev_hash ‖
  row)`` so any out-of-band edit is detected by ``verify()``.
* Semantic Memory — curated, versioned knowledge: ``SemanticStore``. Each
  change is a new version row (also trigger-protected); a lesson must cite
  episodic evidence; ``curated`` status needs a named human via the Governor.
* Predictions (E9): registered before their outcome, with evidence cutoff,
  dataset version, hypothesis and horizon. Outcomes are derived only from bars
  at or before ``as_of``; a prediction whose horizon has not ended is
  ``PENDING`` and is never scored. Calibration counts matured predictions only.

Upstream reuse: registration is validated through upstream
``app.domain.prediction.PredictionRecord`` (horizon after registration,
non-empty evidence) and maturity uses upstream ``maturity_state`` semantics.
Upstream research memory is in-memory only (persistence decisions D1–D7 were
pending there); this module is the product-layer persistence and records that
it does not claim to settle those upstream owner decisions.

No memory operation changes production behaviour: nothing here is read by the
analyzers, the orchestrator's policy, or any lifecycle registry.
"""

from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import tempfile
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Literal

from services.ai_brain.analysis.series import ensure_upstream_importable, time_scale
from services.ai_brain.governor import GovernanceRefusal, Governor
from services.ai_brain.versions import MEMORY_SCHEMA_VERSION

ensure_upstream_importable()
from app.domain.prediction import PredictionRecord as UpstreamPredictionRecord  # noqa: E402

GENESIS = "0" * 64

EPISODE_KINDS = {
    "research_run", "finding", "failed_hypothesis", "regime_observation", "strategy_candidate",
    "candidate_decision", "prediction_registered", "outcome_recorded", "evaluation", "source_fact",
    "improvement_proposal", "governance_event", "research_loop", "challenge_report",
}


def canonical(obj: Any) -> str:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str)


def sha(s: str) -> str:
    return hashlib.sha256(s.encode("utf-8")).hexdigest()


def default_db_path() -> Path:
    explicit = os.getenv("RADAR_AI_MEMORY_DB")
    if explicit:
        return Path(explicit)
    base = os.getenv("RADAR_DATA_DIR")
    root = Path(base) if base else Path(tempfile.gettempdir()) / "radar-chart-ai"
    root.mkdir(parents=True, exist_ok=True)
    return root / "ai_brain_memory.sqlite"


_SCHEMA = """
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS episodes(
  seq INTEGER PRIMARY KEY,
  episode_id TEXT NOT NULL UNIQUE,
  run_id TEXT,
  kind TEXT NOT NULL,
  recorded_at REAL NOT NULL,
  payload TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  chain_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ep_kind ON episodes(kind);
CREATE INDEX IF NOT EXISTS ep_run ON episodes(run_id);
CREATE INDEX IF NOT EXISTS ep_payload_hash ON episodes(payload_hash);
CREATE TRIGGER IF NOT EXISTS ep_no_update BEFORE UPDATE ON episodes BEGIN SELECT RAISE(ABORT, 'episodic memory is append-only'); END;
CREATE TRIGGER IF NOT EXISTS ep_no_delete BEFORE DELETE ON episodes BEGIN SELECT RAISE(ABORT, 'episodic memory is append-only'); END;
CREATE TABLE IF NOT EXISTS lessons(
  row_id INTEGER PRIMARY KEY,
  lesson_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  status TEXT NOT NULL,
  statement TEXT NOT NULL,
  scope TEXT NOT NULL,
  evidence_episode_ids TEXT NOT NULL,
  actor TEXT NOT NULL,
  actor_kind TEXT NOT NULL,
  created_at REAL NOT NULL,
  UNIQUE(lesson_id, version)
);
CREATE TRIGGER IF NOT EXISTS ls_no_update BEFORE UPDATE ON lessons BEGIN SELECT RAISE(ABORT, 'semantic versions are immutable'); END;
CREATE TRIGGER IF NOT EXISTS ls_no_delete BEFORE DELETE ON lessons BEGIN SELECT RAISE(ABORT, 'semantic versions are immutable'); END;
CREATE TABLE IF NOT EXISTS predictions(
  prediction_id TEXT PRIMARY KEY,
  record TEXT NOT NULL,
  registered_at REAL NOT NULL,
  horizon_end REAL NOT NULL,
  episode_id TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS pr_no_update BEFORE UPDATE ON predictions BEGIN SELECT RAISE(ABORT, 'predictions are immutable'); END;
CREATE TRIGGER IF NOT EXISTS pr_no_delete BEFORE DELETE ON predictions BEGIN SELECT RAISE(ABORT, 'predictions are immutable'); END;
CREATE TABLE IF NOT EXISTS outcomes(
  prediction_id TEXT PRIMARY KEY,
  outcome TEXT NOT NULL,
  observed_at REAL NOT NULL,
  episode_id TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS oc_no_update BEFORE UPDATE ON outcomes BEGIN SELECT RAISE(ABORT, 'outcomes are immutable'); END;
CREATE TRIGGER IF NOT EXISTS oc_no_delete BEFORE DELETE ON outcomes BEGIN SELECT RAISE(ABORT, 'outcomes are immutable'); END;
"""


class MemoryError_(GovernanceRefusal):
    pass


class ResearchMemory:
    """One SQLite file holding the episodic chain, semantic versions and predictions."""

    def __init__(self, path: str | Path | None = None, *, clock: Callable[[], float] = time.time,
                 governor: Governor | None = None) -> None:
        self.path = Path(path) if path else default_db_path()
        self.clock = clock
        self.governor = governor or Governor()
        self._lock = threading.RLock()
        self._db = sqlite3.connect(str(self.path), check_same_thread=False, isolation_level=None)
        self._db.execute("PRAGMA journal_mode=WAL")
        self._db.executescript(_SCHEMA)
        self._db.execute("INSERT OR IGNORE INTO meta(key,value) VALUES('schema_version',?)", (MEMORY_SCHEMA_VERSION,))

    # ------------------------------------------------------------------ episodic

    def append(self, kind: str, payload: dict[str, Any], *, run_id: str | None = None, actor: str = "ai-brain") -> dict:
        if kind not in EPISODE_KINDS:
            raise MemoryError_("UNKNOWN_EPISODE_KIND", f"unknown episode kind {kind!r}")
        self.governor.require("append_episode", actor=actor, run_id=run_id)
        body = canonical(payload)
        ph = sha(body)
        with self._lock:
            self._db.execute("BEGIN IMMEDIATE")
            try:
                row = self._db.execute("SELECT seq, chain_hash FROM episodes ORDER BY seq DESC LIMIT 1").fetchone()
                seq = (row[0] + 1) if row else 1
                prev = row[1] if row else GENESIS
                eid = "ep-" + uuid.uuid4().hex
                at = float(self.clock())
                ch = sha(canonical([prev, seq, eid, run_id, kind, at, ph]))
                self._db.execute(
                    "INSERT INTO episodes(seq,episode_id,run_id,kind,recorded_at,payload,payload_hash,prev_hash,chain_hash)"
                    " VALUES(?,?,?,?,?,?,?,?,?)", (seq, eid, run_id, kind, at, body, ph, prev, ch))
                self._db.execute("COMMIT")
            except Exception:
                self._db.execute("ROLLBACK")
                raise
        return {"seq": seq, "episode_id": eid, "run_id": run_id, "kind": kind, "recorded_at": at,
                "payload_hash": ph, "chain_hash": ch}

    def get(self, episode_id: str) -> dict | None:
        r = self._db.execute("SELECT seq,episode_id,run_id,kind,recorded_at,payload,payload_hash,chain_hash FROM episodes "
                             "WHERE episode_id=?", (episode_id,)).fetchone()
        return self._ep(r) if r else None

    @staticmethod
    def _ep(r) -> dict:
        return {"seq": r[0], "episode_id": r[1], "run_id": r[2], "kind": r[3], "recorded_at": r[4],
                "payload": json.loads(r[5]), "payload_hash": r[6], "chain_hash": r[7]}

    def search(self, *, kind: str | None = None, run_id: str | None = None, text: str | None = None,
               limit: int = 50) -> list[dict]:
        q = "SELECT seq,episode_id,run_id,kind,recorded_at,payload,payload_hash,chain_hash FROM episodes WHERE 1=1"
        args: list[Any] = []
        if kind:
            q += " AND kind=?"
            args.append(kind)
        if run_id:
            q += " AND run_id=?"
            args.append(run_id)
        if text:
            q += " AND payload LIKE ? ESCAPE '\\'"
            args.append("%" + text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%")
        q += " ORDER BY seq DESC LIMIT ?"
        args.append(max(1, min(int(limit), 500)))
        return [self._ep(r) for r in self._db.execute(q, args).fetchall()]

    def find_duplicate(self, kind: str, payload: dict[str, Any]) -> dict | None:
        """Duplicate detection: an identical payload of the same kind already recorded."""
        r = self._db.execute("SELECT seq,episode_id,run_id,kind,recorded_at,payload,payload_hash,chain_hash FROM episodes "
                             "WHERE kind=? AND payload_hash=? ORDER BY seq LIMIT 1", (kind, sha(canonical(payload)))).fetchone()
        return self._ep(r) if r else None

    def verify(self) -> dict[str, Any]:
        prev = GENESIS
        n = 0
        for seq, eid, run_id, kind, at, body, ph, ph_prev, ch in self._db.execute(
                "SELECT seq,episode_id,run_id,kind,recorded_at,payload,payload_hash,prev_hash,chain_hash FROM episodes ORDER BY seq"):
            n += 1
            if seq != n:
                return {"ok": False, "length": n, "first_bad_seq": seq, "reason": "sequence gap"}
            if sha(body) != ph:
                return {"ok": False, "length": n, "first_bad_seq": seq, "reason": "payload hash mismatch"}
            if ph_prev != prev or sha(canonical([prev, seq, eid, run_id, kind, at, ph])) != ch:
                return {"ok": False, "length": n, "first_bad_seq": seq, "reason": "chain hash mismatch"}
            prev = ch
        return {"ok": True, "length": n, "head": prev, "first_bad_seq": None, "reason": ""}

    # ------------------------------------------------------------------ semantic

    def propose_lesson(self, statement: str, *, scope: str, evidence_episode_ids: list[str],
                       actor: str = "ai-brain", lesson_id: str | None = None) -> dict:
        self.governor.require("propose_semantic_lesson", actor=actor)
        if not evidence_episode_ids or any(self.get(e) is None for e in evidence_episode_ids):
            raise MemoryError_("LESSON_NEEDS_EPISODIC_EVIDENCE", "a lesson must cite existing episodes")
        lid = lesson_id or ("lesson-" + uuid.uuid4().hex[:12])
        return self._lesson_row(lid, "proposed", statement, scope, evidence_episode_ids, actor, "machine")

    def curate_lesson(self, lesson_id: str, *, actor: str, actor_kind: str, status: Literal["curated", "retired"] = "curated",
                      statement: str | None = None) -> dict:
        self.governor.require("curate_semantic_lesson", actor=actor, actor_kind=actor_kind)
        cur = self.lesson(lesson_id)
        if cur is None:
            raise MemoryError_("UNKNOWN_LESSON", lesson_id)
        return self._lesson_row(lesson_id, status, statement or cur["statement"], cur["scope"],
                                cur["evidence_episode_ids"], actor, actor_kind)

    def _lesson_row(self, lid, status, statement, scope, ev, actor, actor_kind) -> dict:
        with self._lock:
            row = self._db.execute("SELECT MAX(version) FROM lessons WHERE lesson_id=?", (lid,)).fetchone()
            version = (row[0] or 0) + 1
            at = float(self.clock())
            self._db.execute("INSERT INTO lessons(lesson_id,version,status,statement,scope,evidence_episode_ids,actor,actor_kind,created_at)"
                             " VALUES(?,?,?,?,?,?,?,?,?)", (lid, version, status, statement, scope, canonical(ev), actor, actor_kind, at))
        return self.lesson(lid)

    def lesson(self, lesson_id: str, version: int | None = None) -> dict | None:
        q = "SELECT lesson_id,version,status,statement,scope,evidence_episode_ids,actor,actor_kind,created_at FROM lessons WHERE lesson_id=?"
        args: list[Any] = [lesson_id]
        if version is not None:
            q += " AND version=?"
            args.append(version)
        r = self._db.execute(q + " ORDER BY version DESC LIMIT 1", args).fetchone()
        if not r:
            return None
        return {"lesson_id": r[0], "version": r[1], "status": r[2], "statement": r[3], "scope": r[4],
                "evidence_episode_ids": json.loads(r[5]), "actor": r[6], "actor_kind": r[7], "created_at": r[8]}

    def lessons_active_at(self, cutoff: float) -> list[dict]:
        """Point-in-time view: latest version per lesson created ≤ cutoff, if curated then."""
        rows = self._db.execute("SELECT lesson_id, MAX(version) FROM lessons WHERE created_at<=? GROUP BY lesson_id", (cutoff,)).fetchall()
        out = [self.lesson(lid, v) for lid, v in rows]
        return [x for x in out if x and x["status"] == "curated"]

    # ------------------------------------------------------------------ predictions (E9)

    def register_prediction(self, *, subject: str, hypothesis: str, expected_direction: Literal["up", "down", "flat"],
                            confidence: float, evidence_ids: list[str], evidence_cutoff: float, dataset_version: str,
                            horizon_end: float, run_id: str | None = None, flat_band: float = 0.0,
                            evaluation_metric: str = "direction_hit+brier", actor: str = "ai-brain") -> dict:
        self.governor.require("register_prediction", actor=actor, run_id=run_id)
        now = float(self.clock())
        if evidence_cutoff > now:
            raise MemoryError_("EVIDENCE_AFTER_REGISTRATION", "evidence cutoff is in the future of registration (look-ahead)")
        if not (0.0 <= confidence <= 1.0):
            raise MemoryError_("BAD_CONFIDENCE", "confidence must be within [0, 1]")
        pid = "pred-" + uuid.uuid4().hex[:16]
        try:
            up = UpstreamPredictionRecord(
                prediction_id=pid, subject=subject,
                registered_at_utc=datetime.fromtimestamp(now, tz=timezone.utc),
                outcome_horizon_end_utc=datetime.fromtimestamp(horizon_end, tz=timezone.utc),
                evaluation_metric=evaluation_metric,
                event_maturity_rule="matured when a bar at or after horizon_end exists at as_of",
                invalidation_rule="none beyond horizon; immature predictions are never scored",
                evidence_ids=tuple(evidence_ids), creator=actor)
        except Exception as exc:  # pydantic validation from the upstream contract
            raise MemoryError_("PREDICTION_INVALID", str(exc)) from exc
        record = {"prediction_id": pid, "subject": subject, "hypothesis": hypothesis,
                  "expected_direction": expected_direction, "flat_band": flat_band, "confidence": confidence,
                  "evidence_ids": evidence_ids, "evidence_cutoff": evidence_cutoff, "dataset_version": dataset_version,
                  "registered_at": now, "horizon_end": horizon_end, "run_id": run_id,
                  "evaluation_metric": up.evaluation_metric, "event_maturity_rule": up.event_maturity_rule,
                  "upstream_contract": "app.domain.prediction.PredictionRecord"}
        ep = self.append("prediction_registered", record, run_id=run_id, actor=actor)
        with self._lock:
            self._db.execute("INSERT INTO predictions(prediction_id,record,registered_at,horizon_end,episode_id) VALUES(?,?,?,?,?)",
                             (pid, canonical(record), now, horizon_end, ep["episode_id"]))
        return record

    def prediction(self, pid: str) -> dict | None:
        r = self._db.execute("SELECT record FROM predictions WHERE prediction_id=?", (pid,)).fetchone()
        return json.loads(r[0]) if r else None

    def outcome(self, pid: str) -> dict | None:
        r = self._db.execute("SELECT outcome FROM outcomes WHERE prediction_id=?", (pid,)).fetchone()
        return json.loads(r[0]) if r else None

    @staticmethod
    def maturity(record: dict, as_of: float) -> str:
        return "MATURED" if as_of >= record["horizon_end"] else "PENDING"

    def mature_from_bars(self, pid: str, bars: list[dict], *, as_of: float | None = None, actor: str = "ai-brain") -> dict:
        """Derive and record the outcome from bars known at ``as_of`` only.

        PENDING (no write) when the horizon has not ended at ``as_of`` or no bar
        at/after the horizon is available yet. Bars after ``as_of`` are ignored.
        """
        rec = self.prediction(pid)
        if rec is None:
            raise MemoryError_("UNKNOWN_PREDICTION", pid)
        as_of = float(self.clock()) if as_of is None else float(as_of)
        if self.outcome(pid) is not None:
            return {"state": "MATURED", "outcome": self.outcome(pid), "note": "already recorded; never rewritten"}
        if self.maturity(rec, as_of) != "MATURED":
            return {"state": "PENDING", "reason": "horizon not ended at as_of"}
        if not bars:
            return {"state": "PENDING", "reason": "no bars"}
        sc = time_scale(bars[-1]["time"])
        known = [b for b in bars if b["time"] / sc <= as_of]
        base = [b for b in known if b["time"] / sc <= rec["evidence_cutoff"]]
        after = [b for b in known if b["time"] / sc >= rec["horizon_end"]]
        if not base or not after:
            return {"state": "PENDING", "reason": "reference or horizon bar not yet available at as_of"}
        c0, c1 = base[-1]["close"], after[0]["close"]
        ret = (c1 / c0 - 1.0) if c0 else 0.0
        actual = "flat" if abs(ret) <= rec["flat_band"] else ("up" if ret > 0 else "down")
        outcome = {"prediction_id": pid, "reference_time": base[-1]["time"], "outcome_time": after[0]["time"],
                   "reference_close": c0, "outcome_close": c1, "realized_return": ret, "actual_direction": actual,
                   "as_of": as_of, "bars_after_as_of_ignored": len(bars) - len(known)}
        ep = self.append("outcome_recorded", outcome, run_id=rec.get("run_id"), actor=actor)
        with self._lock:
            self._db.execute("INSERT INTO outcomes(prediction_id,outcome,observed_at,episode_id) VALUES(?,?,?,?)",
                             (pid, canonical(outcome), as_of, ep["episode_id"]))
        return {"state": "MATURED", "outcome": outcome}

    def evaluate(self, pid: str, *, as_of: float | None = None) -> dict:
        rec = self.prediction(pid)
        if rec is None:
            raise MemoryError_("UNKNOWN_PREDICTION", pid)
        as_of = float(self.clock()) if as_of is None else float(as_of)
        if self.maturity(rec, as_of) != "MATURED":
            raise MemoryError_("PREDICTION_NOT_MATURED", "immature predictions are never scored")
        out = self.outcome(pid)
        if out is None:
            raise MemoryError_("OUTCOME_NOT_RECORDED", "no matured outcome recorded yet")
        hit = out["actual_direction"] == rec["expected_direction"]
        p = rec["confidence"]
        brier = (p - (1.0 if hit else 0.0)) ** 2
        if hit:
            category = "correct"
        elif out["actual_direction"] == "flat" or rec["expected_direction"] == "flat":
            category = "magnitude_error"
        else:
            category = "direction_error"
        return {"prediction_id": pid, "hit": hit, "brier": brier, "error_category": category,
                "error_decomposition": {"expected": rec["expected_direction"], "actual": out["actual_direction"],
                                        "realized_return": out["realized_return"], "confidence": p},
                "evaluated_at": as_of, "advisory_only": True,
                "note": "evaluation may seed a research proposal; it never changes production logic"}

    def calibration(self, *, as_of: float | None = None, bins: int = 5) -> dict:
        as_of = float(self.clock()) if as_of is None else float(as_of)
        rows = self._db.execute("SELECT prediction_id FROM predictions ORDER BY registered_at").fetchall()
        scored, pending, unrecorded = [], 0, 0
        for (pid,) in rows:
            rec = self.prediction(pid)
            if self.maturity(rec, as_of) != "MATURED":
                pending += 1
                continue
            if self.outcome(pid) is None:
                unrecorded += 1
                continue
            scored.append(self.evaluate(pid, as_of=as_of))
        table = []
        for i in range(bins):
            lo, hi = i / bins, (i + 1) / bins
            members = [s for s in scored if lo <= s["error_decomposition"]["confidence"] < hi or (i == bins - 1 and s["error_decomposition"]["confidence"] == 1.0)]
            if members:
                table.append({"bin": [lo, hi], "n": len(members),
                              "mean_confidence": sum(m["error_decomposition"]["confidence"] for m in members) / len(members),
                              "hit_rate": sum(1 for m in members if m["hit"]) / len(members)})
        half = len(scored) // 2
        drift = None
        if half >= 2:
            b1 = sum(s["brier"] for s in scored[:half]) / half
            b2 = sum(s["brier"] for s in scored[half:]) / (len(scored) - half)
            drift = {"brier_first_half": b1, "brier_second_half": b2, "delta": b2 - b1}
        return {"as_of": as_of, "scored": len(scored), "pending_not_scored": pending, "matured_without_outcome": unrecorded,
                "brier": (sum(s["brier"] for s in scored) / len(scored)) if scored else None,
                "hit_rate": (sum(1 for s in scored if s["hit"]) / len(scored)) if scored else None,
                "reliability": table, "drift": drift}

    # ------------------------------------------------------------------ run context → episode

    def record_run(self, result: dict[str, Any]) -> dict:
        """Persist a finished orchestrator run as an immutable research episode (artifact digests only)."""
        prov = result["provenance"]
        payload = {"provenance": prov, "status": result["status"],
                   "steps": [{"step": s["step"], "status": s["status"], "artifact_id": s.get("artifact_id"), "code": s.get("code")}
                             for s in result["steps"]],
                   "artifacts": {k: v["id"] for k, v in result["artifacts"].items()},
                   "synthesis": result.get("synthesis", {})}
        return self.append("research_run", payload, run_id=prov["run_id"])
