# Wave 4 integration results — 2026-12-17

Integrator: RADAR-Orchestrator (single operator; the agent team was stood down by the owner on 2026-12-17 21:48 Tehran to save tokens, and the orchestrator took over every remaining role).

Branch `exec/master-directive-2026-12-11`, published `717abe6` → `36cf125e6cb9c7e9b0881f62b6b31ed2cbc5bb77` (fast-forward). Draft PR #3 → `main`, not merged. `main` untouched.

## Merges and fixes on top of 717abe6
- 38c5fae agent2 reconciliation docs · 77d748d agent4 D15/D19 · f62c7e3 agent7 D10 · b9ef8b5 agent3 D13 · 38b225c agent4 (incl. DEF-W4-002 font-overflow fix 57882b7) · 31399e6 agent6 D05 · 4a2c054 agent3b D16
- 6298fe2 + 3fc4edc D24 raw perf evidence + PERFORMANCE_RESULTS wave-4 section
- 233450a agent8 security (SEC-W4-001/002, closure matrix)
- cc4ca17 root `conftest.py`: upstream tests act as a test-only `author` principal on `/api/v10/user-indicators` (SEC-W4-002 guard broke 22 upstream tests; upstream files untouched, no assertion changed); `/v1/screener/columns/validate` classified as pure in the route authz inventory; DEF-W4-001 synthetic volatility `>>`→`>>>`
- 36cf125 DEF-W4-003 workspace schema carries the D16 `screener` section; DEF-W4-004 late API response cannot override a switch to the synthetic feed; d10 e2e click/close race

## Commands and results
| Command | SHA | Result |
|---|---|---|
| `.venv/bin/python scripts/verify_import.py` | cc4ca17 | ok=True, 258 entries |
| `.venv/bin/python -m pytest -q tests upstream/shekar-saham/backend/tests` | cc4ca17 | 2121 passed, 2 skipped, 0 failed |
| `(cd packages/chart-core && npm test)` | 36cf125 | 207/207 |
| `(cd apps/web && npm run build && npm test)` | 36cf125 | 196/196 |
| `.venv/bin/python scripts/check_governance.py .` | cc4ca17 | gates closed, 308 source files |
| `(cd apps/desktop && npm test)` | cc4ca17 | 75 passed, 7 skipped, 0 failed |
| `(cd apps/web && npx playwright test)` | 36cf125 working tree before d10 harness change | 127 passed, 1 skipped, 1 failed (d10, DEF-W4-005) |
| `(cd e2e && npx playwright test)` | 36cf125 | 36/36 |
| d10 spec isolated ×8 after harness fix | 36cf125 | 7 × 9/9, 1 × 8/9 |
| GitHub Actions | 36cf125 | push run 50130749568, PR run 50130763791 — 5/5 jobs green each |

Python changes after cc4ca17 are none (36cf125 touches JS and docs only), so the pytest/governance results carry to 36cf125 by content; CI re-ran them on 36cf125 green.

## Still open
- DEF-W4-005 d10 intermittent; D05-GAP-1/2 (no zoom buttons, no go-to-date); D24 quiet-host perf rerun; SEC-012, SEC-013 (owner), SEC-W4-003..008; license (root LICENSE, NOTICE, android UNLICENSED) awaiting owner; D22/D23 BLOCKED; Gemini adapter + `LLM_PROVIDER_ENABLED` awaiting owner.
