"""Reproducibility envelope: same inputs, same id; different inputs, different id.

The point of these tests is that a backtest result can be re-identified from its
inputs alone. Anything that changes the outcome must change the envelope id, and
anything that does not must not. Trust never moves up.
"""

from __future__ import annotations

import pytest

from services.chart_api.backtest_envelope import (
    BacktestRequest,
    CostModel,
    ENGINE_VERSION,
    EnvelopeError,
    build_envelope,
    bars_digest,
    verify_envelope,
)


def make_bars(count: int = 100, start: float = 100.0) -> list[dict]:
    return [
        {
            "time": 1_700_000_000_000 + i * 86_400_000,
            "open": start + i,
            "high": start + i + 2,
            "low": start + i - 2,
            "close": start + i + 1,
            "volume": 1000 + i,
        }
        for i in range(count)
    ]


def make_request(**overrides) -> BacktestRequest:
    base = dict(
        strategy_id="strat-1",
        strategy_source="if close > sma(close, 20) then long",
        symbol="TEST",
        timeframe="1D",
        params={"period": 20},
        cost_model=CostModel(commission_bps=5, slippage_bps=2, spread_bps=1),
        seed=42,
    )
    base.update(overrides)
    return BacktestRequest(**base)


def envelope_for(request=None, bars=None, **kwargs):
    return build_envelope(
        request=request or make_request(),
        bars=bars or make_bars(),
        metrics={"sharpe": 0.9, "trades": 12},
        **kwargs,
    )


def test_the_same_inputs_produce_the_same_envelope_id():
    a = envelope_for()
    b = envelope_for()
    assert a.envelope_id == b.envelope_id
    assert a.dataset_hash == b.dataset_hash
    assert a.request_digest == b.request_digest


def test_the_engine_version_is_recorded():
    envelope = envelope_for()
    assert envelope.engine_version == ENGINE_VERSION
    assert envelope.schema == 1


@pytest.mark.parametrize(
    "changed",
    [
        {"seed": 43},
        {"params": {"period": 21}},
        {"strategy_source": "if close > sma(close, 50) then long"},
        {"symbol": "OTHER"},
        {"cost_model": CostModel(commission_bps=6, slippage_bps=2, spread_bps=1)},
        {"timeframe": "1W"},
    ],
)
def test_any_input_that_changes_the_outcome_changes_the_id(changed):
    base = envelope_for()
    other = envelope_for(request=make_request(**changed))
    assert other.envelope_id != base.envelope_id, f"{changed} did not change the envelope id"


def test_a_changed_dataset_changes_the_id_but_not_the_request_digest():
    base = envelope_for()
    other = envelope_for(bars=make_bars(start=90.0))
    assert other.envelope_id != base.envelope_id
    assert other.dataset_hash != base.dataset_hash
    assert other.request_digest == base.request_digest


def test_metric_values_do_not_change_the_id():
    """Metrics are results, not inputs: they must not be able to fork the id."""
    base = build_envelope(request=make_request(), bars=make_bars(), metrics={"sharpe": 0.9})
    other = build_envelope(request=make_request(), bars=make_bars(), metrics={"sharpe": 9.9})
    assert base.envelope_id == other.envelope_id


def test_the_digest_is_content_based_not_identity_based():
    bars = make_bars()
    copy = [dict(b) for b in bars]
    assert bars_digest(bars) == bars_digest(copy)
    copy[0]["close"] += 0.5
    assert bars_digest(bars) != bars_digest(copy)


def test_an_empty_series_cannot_be_digested():
    with pytest.raises(EnvelopeError) as exc:
        bars_digest([])
    assert exc.value.code == "EMPTY_SERIES"


def test_synthetic_results_are_labelled_synthetic():
    envelope = envelope_for()
    assert envelope.trust == "SYNTHETIC_OR_PAPER"
    assert envelope.verified is False
    assert any("SYNTHETIC_OR_PAPER" in note for note in envelope.notes)


def test_user_imported_series_keep_their_label():
    envelope = envelope_for(trust_level="USER_IMPORTED")
    assert envelope.trust == "USER_IMPORTED"


def test_a_verified_historical_series_may_keep_historical():
    envelope = envelope_for(verified=True, trust_level="HISTORICAL")
    assert envelope.trust == "HISTORICAL"
    assert envelope.verified is True


def test_verification_cannot_be_claimed_for_synthetic_data():
    with pytest.raises(EnvelopeError) as exc:
        envelope_for(verified=True, trust_level=None)
    assert exc.value.code == "TRUST_CONTRADICTION"


def test_unknown_trust_levels_fall_back_to_synthetic_never_up():
    envelope = envelope_for(trust_level="LIVE")
    assert envelope.trust == "SYNTHETIC_OR_PAPER"


def test_a_stored_envelope_can_be_reverified_against_its_inputs():
    request = make_request()
    bars = make_bars()
    envelope = envelope_for(request=request, bars=bars)
    check = verify_envelope(envelope, request=request, bars=bars)
    assert check["matches"] is True
    assert check["dataset_hash_matches"] is True
    assert check["request_digest_matches"] is True


def test_tampering_with_the_series_is_detected_on_reverification():
    request = make_request()
    bars = make_bars()
    envelope = envelope_for(request=request, bars=bars)
    tampered = make_bars(start=101.0)
    check = verify_envelope(envelope, request=request, bars=tampered)
    assert check["matches"] is False
    assert check["dataset_hash_matches"] is False


def test_the_envelope_serialises_to_plain_data():
    payload = envelope_for().as_dict()
    assert payload["schema"] == 1
    assert isinstance(payload["notes"], list)
    assert isinstance(payload["metrics"], dict)
    assert payload["envelope_id"] == envelope_for().envelope_id
