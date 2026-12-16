"""Bridge from the Python chart API to the chart-core engine (Node).

The chart maths has one implementation, ``packages/chart-core``. Rather than
port it to Python (and keep two copies in agreement forever), the API drives a
long-lived Node worker over a line-delimited JSON pipe. The worker exposes a
fixed operation table; nothing caller-supplied is evaluated.

Failure isolation: a crashed, hung or missing worker raises
``EngineUnavailable`` (mapped to a typed 503 refusal) and the next call starts
a fresh worker. A request that the engine refuses raises ``EngineRefusal``
carrying the engine's typed code.
"""

from __future__ import annotations

import itertools
import json
import os
import queue
import shutil
import subprocess
import threading
from pathlib import Path
from typing import Any

WORKER = Path(__file__).resolve().parent / "engine" / "worker.mjs"
MAX_REQUEST_BYTES = 32 * 1024 * 1024


class EngineUnavailable(RuntimeError):
    code = "ENGINE_UNAVAILABLE"


class EngineRefusal(Exception):
    def __init__(self, code: str, message: str, detail: Any = None) -> None:
        super().__init__(message)
        self.code = code
        self.detail = detail


class EngineBridge:
    def __init__(self, timeout: float = 60.0) -> None:
        self.timeout = timeout
        self._proc: subprocess.Popen[str] | None = None
        self._lines: queue.Queue[str | None] = queue.Queue()
        self._lock = threading.Lock()
        self._ids = itertools.count(1)

    def _start(self) -> None:
        node = os.getenv("CHART_NODE_BIN") or shutil.which("node")
        if not node:
            raise EngineUnavailable("node runtime not found")
        try:
            self._proc = subprocess.Popen(
                [node, str(WORKER)],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                text=True,
                encoding="utf-8",
                bufsize=1,
                cwd=str(WORKER.parent),
            )
        except OSError as exc:
            self._proc = None
            raise EngineUnavailable(f"engine could not start: {exc.strerror or exc}") from exc
        # Each worker gets its OWN queue, bound into its pump thread. The pump
        # must never write through ``self._lines``: after a timeout the old
        # worker is killed and a new one started, and the old pump's trailing
        # EOF sentinel (``None``) would otherwise land in the new worker's
        # queue and be misread as "engine exited" (root cause of the wave-1
        # integration failure test_a_hung_engine_times_out_and_recovers).
        lines: queue.Queue[str | None] = queue.Queue()
        self._lines = lines
        proc = self._proc

        def pump() -> None:
            assert proc.stdout is not None
            for line in proc.stdout:
                lines.put(line)
            lines.put(None)

        threading.Thread(target=pump, daemon=True).start()

    def _stop(self) -> None:
        if self._proc is not None:
            proc = self._proc
            self._proc = None
            try:
                proc.kill()
                proc.wait(timeout=5)
            except (OSError, subprocess.TimeoutExpired):
                pass

    def call(self, op: str, args: dict[str, Any] | None = None) -> Any:
        payload = {"id": next(self._ids), "op": op, "args": args or {}}
        line = json.dumps(payload, ensure_ascii=False)
        if len(line) > MAX_REQUEST_BYTES:
            raise EngineRefusal("PAYLOAD_TOO_LARGE", "request exceeds engine payload limit")
        with self._lock:
            if self._proc is None or self._proc.poll() is not None:
                self._start()
            assert self._proc is not None and self._proc.stdin is not None
            try:
                self._proc.stdin.write(line + "\n")
                self._proc.stdin.flush()
            except (BrokenPipeError, OSError) as exc:
                self._stop()
                raise EngineUnavailable(f"engine pipe closed: {exc}") from exc
            while True:
                try:
                    raw = self._lines.get(timeout=self.timeout)
                except queue.Empty as exc:
                    self._stop()
                    raise EngineUnavailable(f"engine timed out after {self.timeout}s") from exc
                if raw is None:
                    self._stop()
                    raise EngineUnavailable("engine exited")
                try:
                    response = json.loads(raw)
                except json.JSONDecodeError:
                    continue  # stray output is not a response
                if response.get("id") == payload["id"]:
                    break
        if response.get("ok"):
            return response.get("result")
        error = response.get("error") or {}
        raise EngineRefusal(error.get("code", "ENGINE_ERROR"), error.get("message", "engine error"), error.get("detail"))

    def close(self) -> None:
        with self._lock:
            self._stop()


_BRIDGE: EngineBridge | None = None
_BRIDGE_LOCK = threading.Lock()


def get_engine() -> EngineBridge:
    global _BRIDGE
    with _BRIDGE_LOCK:
        if _BRIDGE is None:
            _BRIDGE = EngineBridge()
        return _BRIDGE
