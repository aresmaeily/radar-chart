#!/usr/bin/env python3
"""Static governance gate.

The plain grep in CI catches a gate literally written as ``NAME=1``. This
scanner goes further: it walks Python code with ``ast`` and JavaScript/TypeScript
text, and reports every *write* that opens one of the six gates — environment
assignments, ``setdefault``/``update`` calls, dict and object literals — so a
gate cannot be opened through an indirection the grep would miss.

Exit code 0 means no gate is opened anywhere in the tree. Exit code 1 means a
gate was opened; the offending file and line are printed.

Nothing here is allowed to be relaxed to make a run green: the runtime behaviour
is additionally covered by ``tests/product/test_independence.py`` and
``test_governance_*`` in the migrated suite.
"""

from __future__ import annotations

import ast
import re
import sys
from pathlib import Path

GATES = (
    "AI2_ENABLED",
    "SCHEDULER_ENABLED",
    "LIVE_MARKET_DATA_ENABLED",
    "BROKER_ORDERS_ENABLED",
    "EXTERNAL_NOTIFICATIONS_ENABLED",
    "LLM_PROVIDER_ENABLED",
)

TRUTHY = {"1", "true", "yes", "on"}

SKIP_DIRS = {
    ".git",
    "node_modules",
    ".venv",
    "dist",
    "__pycache__",
    "upstream",  # verbatim third-party copy, audited separately by verify_import.py
}

PY_EXT = {".py"}
JS_EXT = {".js", ".mjs", ".cjs", ".ts", ".tsx"}

TEXT_ASSIGN = re.compile(
    r"(?P<name>" + "|".join(GATES) + r")\s*[:=]\s*[\"']?(?P<value>1|true|yes|on)\b",
    re.IGNORECASE,
)
# `obj["GATE"] = "1"` and `obj['GATE'] = true`, which the plain pattern misses
# because the gate name is not immediately followed by the separator.
TEXT_BRACKET_ASSIGN = re.compile(
    r"[\"'](?P<name>" + "|".join(GATES) + r")[\"']\s*\]\s*=\s*[\"']?(?P<value>1|true|yes|on)\b",
    re.IGNORECASE,
)
# A violation message may name a gate; only flag it when it looks like a write.
TEXT_WRITE_CONTEXT = re.compile(
    r"(environ|env\.|process\.env|setItem|settings|config|defaults|\b(?:const|let|var)\b|=\s*\{)",
    re.I,
)

def _is_truthy(node: ast.AST) -> bool:
    if isinstance(node, ast.Constant):
        if isinstance(node.value, bool):
            return node.value
        if isinstance(node.value, (int, float)) and not isinstance(node.value, bool):
            return node.value == 1
        if isinstance(node.value, str):
            return node.value.strip().lower() in TRUTHY
    if isinstance(node, ast.Name) and node.id == "True":
        return True
    return False


class PyScanner(ast.NodeVisitor):
    def __init__(self, path: Path) -> None:
        self.path = path
        self.findings: list[str] = []

    def _record(self, node: ast.AST, what: str) -> None:
        self.findings.append(f"{self.path}:{getattr(node, 'lineno', 0)}: {what}")

    def _gate_in_key(self, key: ast.AST) -> str | None:
        if isinstance(key, ast.Constant) and isinstance(key.value, str) and key.value in GATES:
            return key.value
        return None

    def visit_Assign(self, node: ast.Assign) -> None:
        for target in node.targets:
            if isinstance(target, ast.Subscript):
                gate = self._gate_in_key(target.slice)
                if gate and _is_truthy(node.value):
                    self._record(node, f"{gate} assigned a truthy value")
        self.generic_visit(node)

    def visit_Call(self, node: ast.Call) -> None:
        func = node.func
        attr = func.attr if isinstance(func, ast.Attribute) else None
        if attr in {"setdefault", "update", "setItem"} and node.args:
            key = node.args[0]
            gate = self._gate_in_key(key)
            if gate:
                value = node.args[1] if len(node.args) > 1 else None
                if value is not None and _is_truthy(value):
                    self._record(node, f"{gate} set through {attr}()")
        self.generic_visit(node)

    def visit_Dict(self, node: ast.Dict) -> None:
        for key, value in zip(node.keys, node.values):
            gate = self._gate_in_key(key) if key is not None else None
            if gate and _is_truthy(value):
                self._record(node, f"{gate} opened in a mapping literal")
        self.generic_visit(node)


def scan_python(path: Path) -> list[str]:
    try:
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    except SyntaxError as exc:  # unparsable file is itself a failure
        return [f"{path}: cannot parse ({exc.msg})"]
    scanner = PyScanner(path)
    scanner.visit(tree)
    return scanner.findings


def scan_text(path: Path) -> list[str]:
    findings = []
    for lineno, line in enumerate(path.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
        match = TEXT_ASSIGN.search(line) or TEXT_BRACKET_ASSIGN.search(line)
        if not match:
            continue
        if TEXT_WRITE_CONTEXT.search(line) or TEXT_BRACKET_ASSIGN.search(line):
            name = match.group("name").upper()
            findings.append(f"{path}:{lineno}: {name} opened through an environment/config path")
    return findings


def iter_files(root: Path):
    for path in sorted(root.rglob("*")):
        if not path.is_file():
            continue
        if any(part in SKIP_DIRS for part in path.relative_to(root).parts):
            continue
        if path.suffix in PY_EXT or path.suffix in JS_EXT:
            yield path


def main(argv: list[str]) -> int:
    root = Path(argv[1] if len(argv) > 1 else ".").resolve()
    findings: list[str] = []
    scanned = 0
    for path in iter_files(root):
        scanned += 1
        findings.extend(scan_python(path) if path.suffix in PY_EXT else scan_text(path))

    if findings:
        print("GOVERNANCE GATE OPENED:")
        for line in findings:
            print("  " + line)
        return 1

    print(f"gates closed: scanned {scanned} source files, no gate opened")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
