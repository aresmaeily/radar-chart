"""Trust and provenance rules — the product's non-negotiable safety contract."""

from __future__ import annotations

import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT))

from services.chart_api.trust import (  # noqa: E402
    LabeledSeries,
    Provenance,
    SeriesProvenance,
    Trust,
    downgrade_never_upgrade,
)


def test_unverified_is_always_synthetic_or_paper():
    for provenance in (
        Provenance.SEEDED_FIXTURE,
        Provenance.UNVERIFIED_PROVIDER,
        Provenance.VERIFIED_PROVIDER,
    ):
        series = LabeledSeries("فولاد", "1m", [], SeriesProvenance(provenance, verified=False))
        assert series.trust is Trust.SYNTHETIC_OR_PAPER


def test_user_import_retains_its_label_even_when_unverified():
    series = LabeledSeries(
        "TEST", "1d", [], SeriesProvenance(Provenance.USER_IMPORT, verified=False)
    )
    assert series.trust is Trust.USER_IMPORTED


def test_verified_provider_history_may_retain_historical():
    series = LabeledSeries(
        "TEST", "1d", [],
        SeriesProvenance(Provenance.VERIFIED_PROVIDER, provider_id="tse-official", verified=True),
    )
    assert series.trust is Trust.HISTORICAL


def test_no_path_upgrades_trust_automatically():
    series = LabeledSeries("TEST", "1m", [], SeriesProvenance(Provenance.SEEDED_FIXTURE))
    assert downgrade_never_upgrade(series).trust is series.trust


def test_label_carries_machine_readable_evidence():
    series = LabeledSeries(
        "فولاد", "5m", [{"t": 1}], SeriesProvenance(Provenance.SEEDED_FIXTURE, note="seeded")
    )
    label = series.label()
    assert label["trust"] == "SYNTHETIC_OR_PAPER"
    assert label["provenance"] == "SEEDED_FIXTURE"
    assert label["verified"] is False
    assert label["bar_count"] == 1
