"""Issued-evidence registry and append-only audit log (SEC-001, SEC-002).

* ``issued_evidence`` — every evidence id this server handed out (backtest
  envelopes built by an authenticated principal, approval ids minted at the
  APPROVED transition). Lifecycle transitions look ids up here; an id that is
  not in the table was never issued and is refused.
* ``audit_log`` — one row per lifecycle attempt (accepted or refused,
  including unauthenticated attempts). Rows are hash-chained
  (``hash = sha256(prev_hash || canonical row)``) and SQLite triggers abort any
  UPDATE or DELETE, so the table is append-only at the storage layer and
  ``verify_chain`` detects out-of-band edits of the file.

API keys are never written here; only principal ids.
"""

from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from services.chart_api.data_dir import resolve_data_dir

GENESIS = "0" * 64


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def default_security_db_path() -> str:
    explicit = os.getenv("CHART_SECURITY_DB")
    if explicit:
        return explicit
    return str(resolve_data_dir() / "chart_security.sqlite")


class SecurityStore:
    def __init__(self, path: str | os.PathLike[str]) -> None:
        self.path = str(path)
        if self.path != ":memory:":
            Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(self.path, check_same_thread=False, isolation_level=None)
        self._lock = threading.RLock()
        with self._lock:
            c = self._conn
            c.execute("PRAGMA journal_mode=WAL" if self.path != ":memory:" else "PRAGMA journal_mode=MEMORY")
            c.execute(
                "CREATE TABLE IF NOT EXISTS issued_evidence (kind TEXT NOT NULL, evidence_id TEXT NOT NULL, "
                "strategy_id TEXT NOT NULL, dataset_hash TEXT, issued_by TEXT NOT NULL, issued_at TEXT NOT NULL, "
                "detail TEXT NOT NULL DEFAULT '{}', PRIMARY KEY (kind, evidence_id, strategy_id))"
            )
            c.execute(
                "CREATE TABLE IF NOT EXISTS audit_log (seq INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, "
                "strategy_id TEXT, action TEXT NOT NULL, outcome TEXT NOT NULL, code TEXT, principal TEXT, "
                "roles TEXT, claimed_actor TEXT, detail TEXT NOT NULL, prev_hash TEXT NOT NULL, hash TEXT NOT NULL)"
            )
            c.execute(
                "CREATE TRIGGER IF NOT EXISTS audit_log_no_update BEFORE UPDATE ON audit_log "
                "BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END"
            )
            c.execute(
                "CREATE TRIGGER IF NOT EXISTS audit_log_no_delete BEFORE DELETE ON audit_log "
                "BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END"
            )
            c.execute(
                "CREATE TRIGGER IF NOT EXISTS issued_evidence_no_update BEFORE UPDATE ON issued_evidence "
                "BEGIN SELECT RAISE(ABORT, 'issued_evidence is append-only'); END"
            )

    # ------------------------------------------------------------ evidence
    def issue(self, kind: str, evidence_id: str, *, strategy_id: str, issued_by: str,
              dataset_hash: str | None = None, detail: dict[str, Any] | None = None) -> None:
        with self._lock:
            self._conn.execute(
                "INSERT OR IGNORE INTO issued_evidence(kind, evidence_id, strategy_id, dataset_hash, issued_by, issued_at, detail) "
                "VALUES (?,?,?,?,?,?,?)",
                (kind, evidence_id, strategy_id, dataset_hash, issued_by, _now(), json.dumps(detail or {}, sort_keys=True)),
            )

    def lookup(self, kind: str, evidence_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT strategy_id, dataset_hash, issued_by, issued_at, detail FROM issued_evidence WHERE kind=? AND evidence_id=?",
                (kind, evidence_id),
            ).fetchall()
        return [
            {"strategy_id": r[0], "dataset_hash": r[1], "issued_by": r[2], "issued_at": r[3], "detail": json.loads(r[4])}
            for r in rows
        ]

    # ------------------------------------------------------------ audit
    @staticmethod
    def _row_digest(prev_hash: str, row: dict[str, Any]) -> str:
        canonical = json.dumps(row, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
        return hashlib.sha256((prev_hash + canonical).encode("utf-8")).hexdigest()

    def audit(self, *, action: str, outcome: str, strategy_id: str | None, principal: str | None,
              roles: list[str] | tuple[str, ...] = (), code: str | None = None,
              claimed_actor: str | None = None, detail: dict[str, Any] | None = None) -> dict[str, Any]:
        with self._lock:
            self._conn.execute("BEGIN IMMEDIATE")
            try:
                last = self._conn.execute("SELECT hash FROM audit_log ORDER BY seq DESC LIMIT 1").fetchone()
                prev = last[0] if last else GENESIS
                row = {
                    "at": _now(),
                    "strategy_id": strategy_id,
                    "action": action,
                    "outcome": outcome,
                    "code": code,
                    "principal": principal,
                    "roles": ",".join(sorted(roles)),
                    "claimed_actor": claimed_actor,
                    "detail": json.dumps(detail or {}, sort_keys=True, ensure_ascii=False, default=str),
                }
                digest = self._row_digest(prev, row)
                cur = self._conn.execute(
                    "INSERT INTO audit_log(at, strategy_id, action, outcome, code, principal, roles, claimed_actor, detail, prev_hash, hash) "
                    "VALUES (:at,:strategy_id,:action,:outcome,:code,:principal,:roles,:claimed_actor,:detail,:prev,:hash)",
                    {**row, "prev": prev, "hash": digest},
                )
                self._conn.execute("COMMIT")
            except Exception:
                self._conn.execute("ROLLBACK")
                raise
        return {"seq": cur.lastrowid, **row, "hash": digest}

    _COLS = ("seq", "at", "strategy_id", "action", "outcome", "code", "principal", "roles", "claimed_actor", "detail", "prev_hash", "hash")

    def entries(self, strategy_id: str | None = None) -> list[dict[str, Any]]:
        q = f"SELECT {', '.join(self._COLS)} FROM audit_log"
        args: tuple[Any, ...] = ()
        if strategy_id is not None:
            q += " WHERE strategy_id=?"
            args = (strategy_id,)
        with self._lock:
            rows = self._conn.execute(q + " ORDER BY seq", args).fetchall()
        out = []
        for r in rows:
            d = dict(zip(self._COLS, r))
            d["detail"] = json.loads(d["detail"])
            d["roles"] = [x for x in (d["roles"] or "").split(",") if x]
            out.append(d)
        return out

    def verify_chain(self) -> bool:
        prev = GENESIS
        with self._lock:
            rows = self._conn.execute(f"SELECT {', '.join(self._COLS)} FROM audit_log ORDER BY seq").fetchall()
        for r in rows:
            d = dict(zip(self._COLS, r))
            if d["prev_hash"] != prev:
                return False
            row = {k: d[k] for k in ("at", "strategy_id", "action", "outcome", "code", "principal", "roles", "claimed_actor", "detail")}
            if self._row_digest(prev, row) != d["hash"]:
                return False
            prev = d["hash"]
        return True

    def close(self) -> None:
        with self._lock:
            self._conn.close()


_STORE: SecurityStore | None = None
_STORE_LOCK = threading.Lock()


def get_store() -> SecurityStore:
    global _STORE
    with _STORE_LOCK:
        if _STORE is None:
            _STORE = SecurityStore(default_security_db_path())
        return _STORE


def use_store(store: SecurityStore | None) -> None:
    """Swap the process-wide store (tests use a temp file; None = lazy default)."""
    global _STORE
    with _STORE_LOCK:
        _STORE = store
