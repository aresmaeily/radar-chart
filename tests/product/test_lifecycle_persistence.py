"""Lifecycle registry persistence (SQLite): durable, recoverable, audit intact."""

from __future__ import annotations

import sqlite3

import pytest

from services.chart_api.lifecycle import (
    Evidence,
    LifecycleError,
    LifecycleRegistry,
    LifecycleState,
    SqliteLifecycleStore,
)


@pytest.fixture(autouse=True)
def closed_gates(monkeypatch: pytest.MonkeyPatch):
    for name in ("AI2_ENABLED", "SCHEDULER_ENABLED"):
        monkeypatch.delenv(name, raising=False)


def test_state_and_full_audit_survive_a_restart(tmp_path):
    db = tmp_path / "lc.sqlite"
    reg = LifecycleRegistry(store=SqliteLifecycleStore(db))
    item = reg.create("s-1", "author")
    item.transition(LifecycleState.VALIDATED, actor="author", evidence=Evidence(validation_report={"id": "v", "blocking_problems": []}))
    with pytest.raises(LifecycleError):
        item.transition(LifecycleState.APPROVED, actor="author")
    item.reject(actor="author", reason="skip refused")
    before = item.snapshot()
    reg.store.close()

    reopened = LifecycleRegistry(store=SqliteLifecycleStore(db))
    after = reopened.get("s-1").snapshot()
    assert after == before
    assert after["state"] == "VALIDATED"
    assert [h["to"] for h in after["history"]] == ["DRAFT", "VALIDATED"]
    assert after["refusals"][0]["reason"] == "skip refused"
    # The reopened record keeps persisting.
    reopened.get("s-1").transition(LifecycleState.BACKTESTED, actor="author", evidence=Evidence(backtest_envelope_id="e", dataset_hash="h" * 64))
    third = LifecycleRegistry(store=SqliteLifecycleStore(db))
    assert third.get("s-1").state is LifecycleState.BACKTESTED


def test_duplicates_are_refused_across_restarts(tmp_path):
    db = tmp_path / "lc.sqlite"
    LifecycleRegistry(store=SqliteLifecycleStore(db)).create("s-1", "a")
    with pytest.raises(LifecycleError) as exc:
        LifecycleRegistry(store=SqliteLifecycleStore(db)).create("s-1", "a")
    assert exc.value.code == "DUPLICATE"


def test_a_refused_transition_never_changes_the_persisted_state(tmp_path):
    db = tmp_path / "lc.sqlite"
    reg = LifecycleRegistry(store=SqliteLifecycleStore(db))
    reg.create("s-1", "a")
    with pytest.raises(LifecycleError):
        reg.get("s-1").transition(LifecycleState.VALIDATED, actor="a", evidence=Evidence(validation_report={"id": "v", "blocking_problems": ["x"]}))
    row = sqlite3.connect(db).execute("SELECT state FROM lifecycle WHERE strategy_id='s-1'").fetchone()
    assert row == ("DRAFT",)


def test_the_default_registry_is_persistent_and_in_memory_registries_still_work():
    from services.chart_api.lifecycle import REGISTRY

    assert REGISTRY.store is not None
    assert LifecycleRegistry().store is None
