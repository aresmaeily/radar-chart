"""Regression for the wave-1 integration failure in
test_a_hung_engine_times_out_and_recovers.

Root cause: the stdout pump thread of a killed (timed-out) worker wrote its EOF
sentinel through ``self._lines``, which by then pointed at the *replacement*
worker's queue, so the next healthy call was misreported as "engine exited".
Each worker now owns its queue. This test forces several immediate
kill/restart cycles (the replacement is started before the old pump reaches
EOF, the losing interleaving of the race).
"""

from services.chart_api.engine_bridge import EngineBridge, EngineUnavailable


def test_repeated_timeouts_never_poison_the_next_worker():
    bridge = EngineBridge(timeout=0.001)
    try:
        for _ in range(3):
            bridge.timeout = 0.001
            try:
                bridge.call("meta")
            except EngineUnavailable:
                pass
            bridge.timeout = 30
            assert bridge.call("meta")["engine"] == "@radar/chart-core"
    finally:
        bridge.close()
