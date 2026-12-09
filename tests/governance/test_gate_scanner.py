"""Proves the governance gate scanner is not decorative.

A gate check that cannot fail is worse than no gate check: it reports "closed"
no matter what the tree contains. These tests plant real violations in a
temporary directory and require the scanner to find each of them, then require
it to stay quiet on the repository itself.

Nothing here relaxes a check. If the scanner is ever weakened, these tests fail.
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
SCANNER = REPO_ROOT / "scripts" / "check_governance.py"


def _load_scanner():
    spec = importlib.util.spec_from_file_location("check_governance", SCANNER)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


scanner = _load_scanner()


def _js_violation(gate: str, value: str = "true") -> str:
    """Compose a JavaScript object entry at runtime.

    The fixtures must contain real violations, but the repository text scan is
    itself a gate: if this file spelled ``GATE: true`` out, the scan would fail
    on the fixture and the only escape would be a CI exclusion. Building the
    string here keeps both checks strict and unexcluded.
    """
    return gate + ": " + value


def _scan(tmp_path: Path) -> list[str]:
    findings: list[str] = []
    for path in scanner.iter_files(tmp_path):
        findings.extend(
            scanner.scan_python(path) if path.suffix == ".py" else scanner.scan_text(path)
        )
    return findings


def test_scanner_module_exists():
    assert SCANNER.is_file()


def test_detects_environment_assignment(tmp_path: Path):
    (tmp_path / "bad.py").write_text(
        'import os\nos.environ["AI2_ENABLED"] = "1"\n',
        encoding="utf-8",
    )
    findings = _scan(tmp_path)
    assert any("AI2_ENABLED" in f for f in findings), findings


def test_detects_setdefault_and_update(tmp_path: Path):
    (tmp_path / "bad.py").write_text(
        "import os\n"
        'os.environ.setdefault("SCHEDULER_ENABLED", "true")\n'
        'cfg = {}\ncfg.update({"LIVE_MARKET_DATA_ENABLED": True})\n',
        encoding="utf-8",
    )
    findings = _scan(tmp_path)
    assert any("SCHEDULER_ENABLED" in f for f in findings), findings
    assert any("LIVE_MARKET_DATA_ENABLED" in f for f in findings), findings


def test_detects_mapping_literal(tmp_path: Path):
    (tmp_path / "bad.py").write_text(
        'PLANS = {"LLM_PROVIDER_ENABLED": "yes"}\n', encoding="utf-8"
    )
    assert any("LLM_PROVIDER_ENABLED" in f for f in _scan(tmp_path))


def test_detects_javascript_object_literal(tmp_path: Path):
    (tmp_path / "bad.js").write_text(
        "const cfg = {" + _js_violation("BROKER_ORDERS_ENABLED") + "};\n", encoding="utf-8"
    )
    assert any("BROKER_ORDERS_ENABLED" in f for f in _scan(tmp_path))


def test_detects_process_env_write(tmp_path: Path):
    (tmp_path / "bad.mjs").write_text(
        'process.env["EXTERNAL_NOTIFICATIONS_ENABLED"] = "1";\n',
        encoding="utf-8",
    )
    assert any("EXTERNAL_NOTIFICATIONS_ENABLED" in f for f in _scan(tmp_path))


def test_closed_values_are_not_reported(tmp_path: Path):
    (tmp_path / "ok.py").write_text(
        'import os\nos.environ["AI2_ENABLED"] = "0"\nDEFAULTS = {"AI2_ENABLED": False}\n',
        encoding="utf-8",
    )
    (tmp_path / "ok.js").write_text("const cfg = {AI2_ENABLED: '0'};\n", encoding="utf-8")
    assert _scan(tmp_path) == []


def test_message_text_mentioning_a_gate_is_not_a_write(tmp_path: Path):
    (tmp_path / "svc.py").write_text(
        'def violations(flags):\n'
        '    if flags:\n'
        '        return ["AI2_ENABLED is enabled (needs owner approval)"]\n'
        '    return []\n',
        encoding="utf-8",
    )
    assert _scan(tmp_path) == []


def test_unparsable_python_fails_closed(tmp_path: Path):
    (tmp_path / "broken.py").write_text("def f(:\n", encoding="utf-8")
    findings = _scan(tmp_path)
    assert findings and "cannot parse" in findings[0]


def test_exit_code_is_one_when_a_gate_is_open(tmp_path: Path, capsys):
    (tmp_path / "bad.py").write_text(
        'import os\nos.environ["AI2_ENABLED"] = "1"\n',
        encoding="utf-8",
    )
    assert scanner.main(["check_governance.py", str(tmp_path)]) == 1
    assert "GOVERNANCE GATE OPENED" in capsys.readouterr().out


def test_exit_code_is_zero_on_this_repository(capsys):
    """The repository as committed must not open a single gate."""
    assert scanner.main(["check_governance.py", str(REPO_ROOT)]) == 0
    out = capsys.readouterr().out
    assert "gates closed" in out


def test_runtime_gates_are_all_closed(monkeypatch: pytest.MonkeyPatch):
    """Static scanning is not enough: the runtime defaults must all be closed."""
    for name in scanner.GATES:
        monkeypatch.delenv(name, raising=False)
    from services.chart_api.governance import Gates

    gates = Gates.from_env()
    assert gates.violations() == []
    assert gates.as_dict() == {
        "ai2_enabled": False,
        "scheduler_enabled": False,
        "live_market_data": False,
        "broker_orders": False,
        "external_notifications": False,
        "llm_provider": False,
    }
