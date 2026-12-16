# REPORT — Agent 7 (Platform & Release: Windows desktop + Android + PWA)

Branch `agent7/platform`, base `ad17914`. Worktree `work/team/agent7`.

## Progress log (appended per item)

- **Item 1 — apps/desktop** — commit `9b542c2`. Electron 45.7.0 shell over `apps/web/dist`; `node --test test/*.test.js` → 53 pass / 0 fail / 0 skip (incl. real chart_api sidecar and real Electron runs under Xvfb on linux-arm64). `electron-builder --win --x64 --dir` cross-build OK without Wine; portable exe built with Debian NSIS 3.11; NSIS installer needs Wine/Windows → Owner-gated.
- **Item 1b — PWA** — commit `6f6947e`; CSP connect-src compat `5930e83`.
- **Merge** — `git merge exec/master-directive-2026-12-11` (0162231: Agent 8 security + Agent 5 AI) → merge commit `6a6a324`; only conflict `.gitignore` (kept both: dist-release/ + desktop dirs, and `var/`).
- **Item 1c — desktop same-origin proxy + Agent 8 auth** — `app://radar/{v1/,api/,health,governance}` proxied by main to the loopback sidecar with a per-launch key injected in main (renderer gets `{baseUrl:'',proxied:true}` only; no CORS). Sidecar now gets `CHART_API_PRINCIPALS=[{"id":"desktop-local","roles":["author","operator"],"kind":"machine","key":<per-launch>}]`, inherited keys/principal files dropped, `CHART_CORS_ORIGINS=http://127.0.0.1:<port>` (merged chart_api rejects `app://` origins at startup, so the old value would have crashed it). Fixed `isApiPath` ('/healthy.js' was proxied; now namespaces need '/', endpoints exact or '/'). `node --test test/*.test.js` → **57 pass / 0 fail / 0 skip** incl. REAL merged chart_api (401 no key, 401 wrong key, 201 as desktop-local, no CORS grant for http://localhost:5173) and REAL Electron 45.7.0 under Xvfb (keyless renderer POST /v1/lifecycle via proxy → 201 desktop-local). Note: the sandbox had lost Xvfb + GTK libs since wave 1; reinstalled with apt (xvfb xauth libgtk-3-0t64 libnss3 …). → *Tested (Linux arm64)*; Windows still Owner-gated.
