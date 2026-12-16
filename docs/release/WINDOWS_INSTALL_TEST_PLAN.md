# Windows install / upgrade / rollback test plan

Status: **Owner-gated** — nothing in this plan has been executed on Windows. Cross-built artifacts
from Linux exist (`make release-artifacts`); they are evidence of packaging only.

## Environment

- Windows 11 x64 (23H2+) and Windows 10 22H2 x64, clean VM snapshots, non-admin standard user + one
  admin run. Two monitors (or a VM with two displays) for the multi-monitor cases. Persian (fa-IR)
  display language on one run, English on the other.
- Artifacts: `RadarChart-<v>-win-x64-portable.exe`, NSIS `RadarChart-<v>-win-x64.exe` built on
  Windows (`npm run dist:win`), previous release's installer for upgrade/rollback. Verify
  `sha256sum -c SHA256SUMS` (PowerShell: `Get-FileHash -Algorithm SHA256`) first.
- Record for every case: OS build, artifact SHA-256, pass/fail, screenshot, `%APPDATA%\RadarChart`
  listing, Event Viewer application errors.

## Cases

| # | Case | Steps | Pass when |
|---|---|---|---|
| W1 | SmartScreen / unsigned | run installer | Warning shown (unsigned is expected until signed); after signing: publisher shown |
| W2 | Install per-user | NSIS, default dir, standard user | no UAC prompt; `%LOCALAPPDATA%\Programs\RadarChart`; Start-menu + desktop shortcut «رادار چارت» |
| W3 | Custom dir | choose `D:\Apps\Radar` | app runs from there; uninstall removes it |
| W4 | First run | launch | window opens, chart canvas paints candles, trust badge = synthetic/paper, Persian RTL layout, no console errors (`RADAR_DESKTOP_DEVTOOLS=1`) |
| W5 | Offline | disable network, launch | app fully usable on synthetic feed |
| W6 | Security | DevTools: `eval('1')`, inject inline `<script>`, `window.open('https://x')`, drag a link | all refused / external https opens OS browser only |
| W7 | Single instance | launch twice | second launch focuses the first window |
| W8 | Window state | move/resize/maximize, quit, relaunch | restored; unplug 2nd monitor, relaunch → window on primary, fully visible |
| W9 | Storage | create layout/drawings, quit, relaunch | persisted in `%APPDATA%\RadarChart`; corrupt `window-state.json` → defaults, no crash |
| W10 | Crash recovery | Task Manager kill renderer (`--type=renderer`) | reloads (throttled), main survives |
| W11 | Sidecar (optional) | `set RADAR_DESKTOP_SIDECAR=1`, repo checkout + `py -3` with requirements | `/health` via app://radar proxy OK, gates all closed, `netstat` shows 127.0.0.1 only; quit → port closed, python gone |
| W12 | Portable | run portable exe from USB/temp | runs without install; data in `%APPDATA%\RadarChart` |
| W13 | Upgrade | install previous version, create data, install new over it | same install dir, data kept, version in About = new |
| W14 | Rollback | per `ROLLBACK.md`: uninstall new (keep data), install previous | previous opens the data (forward-compatible) or shows the documented message |
| W15 | Uninstall | Apps & features → uninstall | program dir + shortcuts removed; user data kept unless "delete app data" chosen |
| W16 | Performance | 4-chart layout, 10k bars, replay 10 min | record cold start, RSS (Task Manager), FPS during pan; compare to `docs/benchmark` budget |
| W17 | Keyboard / a11y | Tab order, shortcuts, Narrator on toolbar | focus visible, labels in Persian |

## Exit criteria

All of W2, W4–W10, W13–W15 pass on both OS versions; failures logged with evidence in
`docs/qa/` by Agent 6. Only then may D19 be reported as "Windows device verified".
