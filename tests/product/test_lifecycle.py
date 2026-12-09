"""Lifecycle governance: DRAFT → VALIDATED → BACKTESTED → REVIEWED → APPROVED →
PAPER-ELIGIBLE, with no automatic promotion.

Every test here is about a refusal as much as a success. A governance state
machine that only tests the happy path proves nothing.
"""

from __future__ import annotations

import pytest

from services.chart_api.lifecycle import (
    ORDER,
    Evidence,
    LifecycleError,
    LifecycleRegistry,
    LifecycleState,
    StrategyLifecycle,
)


@pytest.fixture()
def lifecycle() -> StrategyLifecycle:
    return StrategyLifecycle(strategy_id="strat-1", author="author-a")


@pytest.fixture(autouse=True)
def closed_gates(monkeypatch: pytest.MonkeyPatch):
    for name in (
        "AI2_ENABLED",
        "SCHEDULER_ENABLED",
        "LIVE_MARKET_DATA_ENABLED",
        "BROKER_ORDERS_ENABLED",
        "EXTERNAL_NOTIFICATIONS_ENABLED",
        "LLM_PROVIDER_ENABLED",
    ):
        monkeypatch.delenv(name, raising=False)


VALIDATION = Evidence(validation_report={"id": "val-1", "blocking_problems": [], "checks": 12})
BACKTEST = Evidence(backtest_envelope_id="env-1", dataset_hash="a" * 64)
REVIEW = Evidence(review={"reviewer": "reviewer-b", "decision": "approve"})
APPROVAL = Evidence(approval={"approver": "owner", "rationale": "risk acceptable"})
PAPER = Evidence(approval_id="approval-1")


def advance_to_backtested(lifecycle: StrategyLifecycle) -> None:
    lifecycle.transition(LifecycleState.VALIDATED, actor="author-a", evidence=VALIDATION)
    lifecycle.transition(LifecycleState.BACKTESTED, actor="author-a", evidence=BACKTEST)


def test_the_declared_order_is_exactly_the_six_required_states():
    assert [s.value for s in ORDER] == [
        "DRAFT",
        "VALIDATED",
        "BACKTESTED",
        "REVIEWED",
        "APPROVED",
        "PAPER_ELIGIBLE",
    ]


def test_a_new_strategy_starts_in_draft_with_an_audit_entry(lifecycle: StrategyLifecycle):
    snapshot = lifecycle.snapshot()
    assert snapshot["state"] == "DRAFT"
    assert snapshot["next_state"] == "VALIDATED"
    assert len(snapshot["history"]) == 1
    assert snapshot["history"][0]["detail"]["event"] == "created"


def test_the_full_path_succeeds_with_evidence_at_each_step(lifecycle: StrategyLifecycle):
    advance_to_backtested(lifecycle)
    lifecycle.transition(LifecycleState.REVIEWED, actor="reviewer-b", evidence=REVIEW)
    lifecycle.transition(LifecycleState.APPROVED, actor="owner", evidence=APPROVAL)
    lifecycle.transition(LifecycleState.PAPER_ELIGIBLE, actor="owner", evidence=PAPER)

    assert lifecycle.state is LifecycleState.PAPER_ELIGIBLE
    assert lifecycle.next_state is None
    assert len(lifecycle.history) == 6  # created + five transitions


def test_skipping_a_state_is_refused(lifecycle: StrategyLifecycle):
    with pytest.raises(LifecycleError) as exc:
        lifecycle.transition(LifecycleState.BACKTESTED, actor="author-a", evidence=BACKTEST)
    assert exc.value.code == "SKIP_REFUSED"
    assert lifecycle.state is LifecycleState.DRAFT


def test_moving_backwards_is_refused(lifecycle: StrategyLifecycle):
    advance_to_backtested(lifecycle)
    with pytest.raises(LifecycleError) as exc:
        lifecycle.transition(LifecycleState.VALIDATED, actor="author-a", evidence=VALIDATION)
    assert exc.value.code == "BACKWARDS"
    assert lifecycle.state is LifecycleState.BACKTESTED


def test_a_machine_actor_cannot_validate_past_review(lifecycle: StrategyLifecycle):
    advance_to_backtested(lifecycle)
    with pytest.raises(LifecycleError) as exc:
        lifecycle.transition(
            LifecycleState.REVIEWED, actor="scheduler", actor_kind="machine", evidence=REVIEW
        )
    assert exc.value.code == "HUMAN_REQUIRED"
    assert lifecycle.state is LifecycleState.BACKTESTED


def test_a_machine_actor_cannot_reach_approval_or_paper_eligibility(lifecycle: StrategyLifecycle):
    advance_to_backtested(lifecycle)
    lifecycle.transition(LifecycleState.REVIEWED, actor="reviewer-b", evidence=REVIEW)
    with pytest.raises(LifecycleError) as exc:
        lifecycle.transition(
            LifecycleState.APPROVED, actor="auto", actor_kind="machine", evidence=APPROVAL
        )
    assert exc.value.code == "HUMAN_REQUIRED"


def test_validation_with_blocking_problems_is_refused(lifecycle: StrategyLifecycle):
    bad = Evidence(validation_report={"id": "v", "blocking_problems": ["lookahead in rule 3"]})
    with pytest.raises(LifecycleError) as exc:
        lifecycle.transition(LifecycleState.VALIDATED, actor="author-a", evidence=bad)
    assert exc.value.code == "VALIDATION_FAILED"
    assert lifecycle.state is LifecycleState.DRAFT


def test_validation_without_a_report_is_refused(lifecycle: StrategyLifecycle):
    with pytest.raises(LifecycleError) as exc:
        lifecycle.transition(LifecycleState.VALIDATED, actor="author-a")
    assert exc.value.code == "EVIDENCE_MISSING"


def test_backtest_requires_an_envelope_and_a_dataset_hash(lifecycle: StrategyLifecycle):
    lifecycle.transition(LifecycleState.VALIDATED, actor="author-a", evidence=VALIDATION)
    with pytest.raises(LifecycleError) as exc:
        lifecycle.transition(
            LifecycleState.BACKTESTED, actor="author-a", evidence=Evidence(backtest_envelope_id="x")
        )
    assert exc.value.code == "EVIDENCE_MISSING"


def test_a_rejecting_review_does_not_advance(lifecycle: StrategyLifecycle):
    advance_to_backtested(lifecycle)
    with pytest.raises(LifecycleError) as exc:
        lifecycle.transition(
            LifecycleState.REVIEWED,
            actor="reviewer-b",
            evidence=Evidence(review={"reviewer": "reviewer-b", "decision": "reject"}),
        )
    assert exc.value.code == "REVIEW_REJECTED"
    assert lifecycle.state is LifecycleState.BACKTESTED


def test_self_approval_is_refused(lifecycle: StrategyLifecycle):
    advance_to_backtested(lifecycle)
    lifecycle.transition(LifecycleState.REVIEWED, actor="reviewer-b", evidence=REVIEW)
    with pytest.raises(LifecycleError) as exc:
        lifecycle.transition(
            LifecycleState.APPROVED,
            actor="owner",
            evidence=Evidence(approval={"approver": "author-a", "rationale": "looks fine"}),
        )
    assert exc.value.code == "SELF_APPROVAL_REFUSED"


def test_approval_without_a_rationale_is_refused(lifecycle: StrategyLifecycle):
    advance_to_backtested(lifecycle)
    lifecycle.transition(LifecycleState.REVIEWED, actor="reviewer-b", evidence=REVIEW)
    with pytest.raises(LifecycleError) as exc:
        lifecycle.transition(
            LifecycleState.APPROVED,
            actor="owner",
            evidence=Evidence(approval={"approver": "someone-else"}),
        )
    assert exc.value.code == "EVIDENCE_MISSING"


def test_paper_eligibility_refuses_while_ai2_gate_is_open(
    lifecycle: StrategyLifecycle, monkeypatch: pytest.MonkeyPatch
):
    advance_to_backtested(lifecycle)
    lifecycle.transition(LifecycleState.REVIEWED, actor="reviewer-b", evidence=REVIEW)
    lifecycle.transition(LifecycleState.APPROVED, actor="owner", evidence=APPROVAL)
    monkeypatch.setenv("AI2_ENABLED", "1")
    with pytest.raises(LifecycleError) as exc:
        lifecycle.transition(LifecycleState.PAPER_ELIGIBLE, actor="owner", evidence=PAPER)
    assert exc.value.code == "GATE_OPEN"
    assert lifecycle.state is LifecycleState.APPROVED


def test_paper_eligibility_refuses_while_the_scheduler_gate_is_open(
    lifecycle: StrategyLifecycle, monkeypatch: pytest.MonkeyPatch
):
    advance_to_backtested(lifecycle)
    lifecycle.transition(LifecycleState.REVIEWED, actor="reviewer-b", evidence=REVIEW)
    lifecycle.transition(LifecycleState.APPROVED, actor="owner", evidence=APPROVAL)
    monkeypatch.setenv("SCHEDULER_ENABLED", "true")
    with pytest.raises(LifecycleError) as exc:
        lifecycle.transition(LifecycleState.PAPER_ELIGIBLE, actor="owner", evidence=PAPER)
    assert exc.value.code == "GATE_OPEN"


def test_reaching_the_same_state_twice_is_refused(lifecycle: StrategyLifecycle):
    lifecycle.transition(LifecycleState.VALIDATED, actor="author-a", evidence=VALIDATION)
    with pytest.raises(LifecycleError) as exc:
        lifecycle.transition(LifecycleState.VALIDATED, actor="author-a", evidence=VALIDATION)
    assert exc.value.code == "ALREADY_IN_STATE"


def test_no_automatic_promotion_entry_point_exists():
    """The module must not expose a timer, scheduler or auto-advance helper."""
    import inspect

    import services.chart_api.lifecycle as module

    public = [name for name in dir(module) if not name.startswith("_")]
    forbidden = {"auto_advance", "tick", "run_scheduler", "promote", "schedule"}
    assert forbidden.isdisjoint(public)
    source = inspect.getsource(module)
    assert "APScheduler" not in source
    assert "threading.Timer" not in source
    assert "while True" not in source


def test_a_refusal_can_be_recorded_for_the_audit_trail(lifecycle: StrategyLifecycle):
    advance_to_backtested(lifecycle)
    lifecycle.reject(actor="reviewer-b", reason="evidence incomplete")
    snapshot = lifecycle.snapshot()
    # A refusal is recorded but never appears as a transition.
    assert [h["to"] for h in snapshot["history"]] == ["DRAFT", "VALIDATED", "BACKTESTED"]
    assert snapshot["state"] == "BACKTESTED"


def test_the_registry_is_isolated_and_refuses_duplicates():
    registry = LifecycleRegistry()
    registry.create("a", "author")
    with pytest.raises(LifecycleError) as exc:
        registry.create("a", "author")
    assert exc.value.code == "DUPLICATE"
    with pytest.raises(LifecycleError) as exc:
        registry.get("missing")
    assert exc.value.code == "NOT_FOUND"


def test_a_transition_requires_an_actor(lifecycle: StrategyLifecycle):
    with pytest.raises(LifecycleError) as exc:
        lifecycle.transition(LifecycleState.VALIDATED, actor="", evidence=VALIDATION)
    assert exc.value.code == "ACTOR_REQUIRED"


def test_history_is_append_only_and_ordered(lifecycle: StrategyLifecycle):
    advance_to_backtested(lifecycle)
    history = lifecycle.snapshot()["history"]
    assert [h["seq"] for h in history] == sorted(h["seq"] for h in history)
    assert [h["to"] for h in history] == ["DRAFT", "VALIDATED", "BACKTESTED"]
    assert all(h["at"] for h in history)
