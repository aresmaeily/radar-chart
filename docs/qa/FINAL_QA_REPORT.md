# RADAR CHART — Final QA Report (Independent QA, Agent 6, wave 3)

## خلاصه فارسی

- **نسخهٔ آزموده‌شده:** شاخهٔ ادغام `exec/master-directive-2026-12-11` در کامیت `0e96f27` (همهٔ کارهای موج ۲)، ادغام‌شده در `agent6/qa-baseline` به‌همراه اصلاحات ابزار آزمون QA. هیچ‌کدام «CI verified» نیست (Push در دسترس نیست). «Browser verified» یعنی Chromium بی‌سر (Playwright 1.66) روی همین سرور لینوکسی aarch64، نه دستگاه واقعی.
- **مجموعهٔ آزمون منشور:** همه سبز — verify_import `ok=True` (۲۵۸ مدخل)؛ pytest ‏۱۹۹۰ موفق، ۲ ردشده، ۰ شکست؛ chart-core ‏۱۷۸/۱۷۸؛ apps/web ‏۱۵۶/۱۵۶؛ اسکنر حاکمیت: شش دروازه بسته.
- **آزمون مرورگر:** E2E کامل apps/web با `E2E_DIST`: ‏۹۲ موفق، ۱ ردشده (آزمون صداقت «بدون مسیرهای کمّی» که چون بک‌اند آن مسیرها را دارد اجرا نمی‌شود). مجموعهٔ مستقل QA در ریشه (`e2e/`): ‏۳۶ از ۳۶ موفق، هم با سرورهای خودش و هم با سرورهای مشترک.
- **دو ایراد ابزار آزمون رفع شد:** DEF-W3-001 (بازسازی dist اشتباه در آزمون‌های موج ۲؛ با آزمون بازگشتی) و DEF-W3-002 (به‌روزرسانی چیدمان آزمون‌های QA به مدل احراز هویت جدید با کلید API و نقش‌ها، و به پوستهٔ جدید رابط کاربری). هیچ assertion ای ضعیف نشد.
- **امنیت (روی سرور واقعی و در مرورگر):** بدون کلید ← ۴۰۱؛ نقش نادرست ← ۴۰۳ ROLE_REQUIRED؛ خودبازبینی و خودتأییدی ← ۴۰۳؛ بازبین و تأییدکنندهٔ یکسان ← ۴۰۳ DISTINCT_APPROVER_REQUIRED؛ ادعای هویت دیگر ← ۴۰۳ IDENTITY_MISMATCH؛ بدنهٔ بزرگ‌تر از ۱ مگابایت ← ۴۱۳؛ درخواست‌های پیاپی ← ۴۲۹ با `Retry-After`. کلید فقط در sessionStorage است و در localStorage پیدا نشد.
- **کارایی:** API همان روش موج ۱ (حدود ۰٫۱ تا ۱ میلی‌ثانیه کندتر، احتمالاً به‌خاطر میان‌افزارهای امنیتی جدید — تأییدنشده). حالا که برنامه رسم می‌کند، زمان در سطح برنامه هم اندازه‌گیری شد: بالا آمدن تا آماده p50 ‏۳۴۷ms (فید ساختگی) / ‏۶۳۱ms (API)؛ چیدمان ۱۶ نمودار تا رسم کامل p50 ‏۵۰۵ms / ‏۲۵۰۱ms. همهٔ آستانه‌ها «Provisional» هستند.
- **ایرادهای باز:** P0 هیچ؛ P1 هیچ (تنها P1 رفع شد)؛ P2 سه مورد (تایم‌فریم سفارشی بی‌سقف و تاریخ‌های ناممکن + خطای مدیریت‌نشدهٔ جلالی؛ هشدار با سطح خالی؛ پذیرش نماد ناشناخته در دیده‌بان)؛ P3 پنج مورد. جزئیات در `docs/qa/DEFECTS.md`.
- **مسدود / وابسته به مالک:** نصب‌کنندهٔ ویندوز و آزمون روی ماشین ویندوز (Owner-gated)، ساخت APK اندروید (Blocked — JDK/SDK نیست) و آزمون دستگاه (Owner-gated)، CI (Blocked — Push نیست)، فعال‌سازی هر یک از شش دروازه (Owner-gated).
- هیچ درصد کلی تکمیل گزارش نمی‌شود (مدل وزن‌دهی مصوب مالک وجود ندارد).

---

## 1. Scope and build

| Item | Value |
|---|---|
| Integrated build | `exec/master-directive-2026-12-11` @ `0e96f27` merged into `agent6/qa-baseline` |
| QA commits this wave | `ba1f8a5` (DEF-W3-001), `f5aa968` (root e2e on wave-2 model), `485d45d` (perf + exploratory + DEFECTS), this report's commit |
| Host | linux aarch64, 2 CPU, node 22, python 3.12, Chromium 1259 headless (SwiftShader) |
| Not available | push/CI, Windows host, Android SDK/JDK/device, GPU |
| Gates | all six closed throughout (governance scanner + `/governance` + `/health`) |

## 2. Test results (real counts, this worktree, merged build)

| Suite | Command | Result |
|---|---|---|
| Import integrity | `.venv/bin/python scripts/verify_import.py` | `entries=258 text=249 binary=9 bytes=3797691 source_rehashed=0 ok=True` |
| Python (product + migrated upstream) | `.venv/bin/python -m pytest -q -p no:cacheprovider tests upstream/shekar-saham/backend/tests` | **1990 passed, 2 skipped, 0 failed**, EXIT 0 (1992 collected = tests 1142 [ai 171, governance 12, migration 9, product 132, quant 38, reference 668, security 112] + upstream 850; counted from progress output, this pytest config prints no summary line) |
| chart-core | `cd packages/chart-core && npm test` | `# tests 178 # pass 178 # fail 0` |
| web unit | `cd apps/web && npm run build && npm test` | `built 50 files, 856.4 KiB` · `# tests 156 # pass 156 # fail 0` |
| Governance | `.venv/bin/python scripts/check_governance.py .` | `gates closed: scanned 265 source files, no gate opened` |
| apps/web E2E (all 15 spec files) | `E2E_DIST=/tmp/a6w3/dist E2E_PORT=4851 E2E_API_PORT=8951 E2E_QUANT_API_PORT=8952 npx playwright test --config playwright.config.mjs` | **92 passed, 1 skipped (2.0m)** — skip = wave2-quant "no quant routes" honesty branch (backend publishes them) |
| Root QA e2e (independent) | `cd e2e && npx playwright test` (own servers) | **36 passed (59.2s)**; also 36/36 with `E2E_REUSE_SERVERS=1` (55.5s) |
| Red check for DEF-W3-001 | pre-fix wave2-quant spec with `E2E_DIST` | 3 failed (reproduced), green after fix |

Evidence: `docs/qa/evidence/web-e2e-wave3.txt`, `docs/qa/evidence/root-e2e-wave3.txt`.

## 3. Per-area status

Vocabulary: **Implemented** (code exists) · **Tested** (automated tests exercise real behaviour) · **Browser verified** (headless Chromium against the shipped build; not a physical device) · **Blocked** · **Owner-gated** · **Provisional** (threshold or preset not owner-approved). "QA" column = what Agent 6 verified independently this wave.

| Area | Status | QA evidence (wave 3) | Open defects |
|---|---|---|---|
| Independence from RADAR BOURSE website | Implemented, Tested, Browser verified | `/health` `website_required:false`; SECW-06 no third-party origin; app boots on in-page feed with API down | — |
| Chart types (13: candles, hollow, volume candles, OHLC, line, area, baseline, Heikin-Ashi, renko, range, line-break, kagi, P&F) | Implemented, Tested, Browser verified | E2E-03; explore1 `chart-types`: all 13 paint, no error | — |
| Timeframes incl. custom | Implemented, Tested, Browser verified (built-in) | E2E-04; invalid strings refused with typed toast; 10R/1000R honestly refused (needs tick data) | DEF-W3-003 (P2) |
| Drawings (17 tools, edit, undo/redo, persistence, import/export) | Implemented, Tested, Browser verified | E2E-06, drawings-* specs; import fuzz: `__proto__` inert, bad type / non-finite / non-JSON refused, markup inert | DEF-W3-008 (P3) |
| Layouts 1–16 + sync | Implemented, Tested, Browser verified | E2E-07; 16 charts all paint (synthetic 505 ms, API 2.5 s); mobile 390 16/16 painted, no overflow | DEF-W3-007 (P3) |
| Replay (9 speeds) | Implemented, Tested, Browser verified | E2E-08; 9 speeds; start/end edges show typed messages; replay on 16 charts runs; TF change stops replay cleanly | — |
| Jalali / Persian / RTL / Tehran TZ | Implemented, Tested, Browser verified | E2E-10/11; crosshair Jalali ↔ Gregorian toggle, Persian ↔ Latin digits, `Asia/Tehran (UTC+۰۳:۳۰)` | DEF-W3-003 (uncaught Jalali error at extreme TFs) |
| AI chart analysis / narrate / «چرا؟» | Implemented, Tested, Browser verified | explore2: deterministic analysis on 99 bars, trust `SYNTHETIC_OR_PAPER`, all gates shown closed, narrate refused without key, LLM refusal honest; «چرا؟» covered by wave2-ai E2E (passed in this run) | DEF-W3-006 (P3) |
| Strategy designer + candidate lifecycle (SoD) | Implemented, Tested, Browser verified | Browser: selfie key → SELF_REVIEW_REFUSED / SELF_APPROVAL_REFUSED; dual key review OK then approve → DISTINCT_APPROVER_REQUIRED; distinct approver → `approved_for_lifecycle_entry`. API: wrong role 403, forged actor 403 IDENTITY_MISMATCH, machine actor_kind 409 HUMAN_APPROVAL_REQUIRED, approved→rejected 409 ILLEGAL_TRANSITION. Only design/backtest/review/decision carried `X-API-Key`; key not in localStorage | — |
| Strategy lifecycle (`/v1/lifecycle`) | Implemented, Tested | API: no key / wrong key 401, reviewer creating 403, author-only validation report, self-review/self-approval 403, approver claiming another identity 403, approval id server-minted; root e2e SEC-001/002 | — |
| Backtest / walk-forward | Implemented, Tested, Browser verified | explore2: 1 500-bar backtest, metrics + 30 trades, WF 3 OOS folds with selection-bias note, `SYNTHETIC_OR_PAPER`; no key / wrong key → 401 with Persian hint. Cost preset `tse` is **Provisional** | — |
| Screener | Implemented, Tested, Browser verified | server path 11/18; syntax error, `__import__`, markup, 5 kB expression → refused (422), no silent local re-run; API down → labelled local path | — |
| Alerts | Implemented, Tested, Browser verified (happy path by wave2-ai E2E) | external notifications shown gated; price alert fires on replayed bar (E2E) | DEF-W3-004 (P2) |
| Watchlists | Implemented, Tested, Browser verified | markup symbol rendered as text, no XSS; prices labelled synthetic | DEF-W3-005 (P2) |
| API-down fallback | Implemented, Tested, Browser verified | `?api=` dead port → status «API در دسترس نیست — فید ساختگی درون‌صفحه», trust badge synthetic, chart painted; AI/backtest say unavailable and show no substitute | — |
| Security (authn/z, SoD, 413, 429, CSP, XSS) | Implemented, Tested, Browser verified | 413 at 1 MiB incl. lying Content-Length; 429 + `retry-after: 2`; CSP-01/02; SECW-01..06 | DEF-W3-010 (info) |
| Performance | Provisional (targets not owner-approved) | §4 | DEF-W3-007, -008 |
| Windows desktop | Implemented, Tested (Linux arm64 Electron under Xvfb, per A7); NSIS installer + Windows target machine **Owner-gated** | not re-run by QA this wave | DEF-W3-009 (P3) |
| Android | Implemented (Capacitor project, 11 tests per A7); APK/AAB build **Blocked** (no JDK/SDK); device acceptance **Owner-gated** | not re-run by QA | — |
| CI | **Blocked** (no push) | — | — |
| Six gates (AI2, scheduler, live data, broker, external notifications, LLM) | **Owner-gated**, closed | scanner + `/governance` + every AI panel shows «بسته» | — |

## 4. Performance (same method as wave 1; details `docs/benchmark/PERFORMANCE_RESULTS.md` "Wave 3 rerun")

| Measurement | Wave 1 p50/p95 ms | Wave 3 p50/p95 ms |
|---|---|---|
| API in-process bars (1 000 returned of 3 000 asked) | 6.83 / 7.16 | 7.62 / 8.00 |
| API HTTP bars 1 000 (97.8 KB) | 5.82 / 6.03 | 6.74 / 7.04 |
| Library render 1k / 10k / 40k bars | 32.1 / 49.3 / 118.3 (p50) | 31.3 / 37.7 / 107.1 (p50) |
| Pan / zoom frame | 2-vsync floor (~33 ms) | unchanged |
| **App** boot → ready (synthetic, n=20) | not measurable (DEF-A6-001) | 347 / 363 |
| **App** boot → ready (real API, n=10) | not measurable | 631 / 778 |
| **App** 16-chart layout all painted (synthetic / API) | not measurable | 505 / 546 · 2 501 / 2 735 |

All thresholds **Provisional**. Not measured: replay frame time under load, memory growth with forced GC, Windows/Android target hardware.

## 5. Open defects (by severity) — full repro in `docs/qa/DEFECTS.md`

- **P0:** none.
- **P1:** none open. DEF-W3-001 (E2E served-dist mismatch) — Fixed with regression test.
- **P2:** DEF-W3-003 custom timeframe unbounded → impossible synthetic dates + uncaught Jalali error · DEF-W3-004 alert armed with empty level · DEF-W3-005 watchlist accepts unknown symbols (one shown with a synthetic price). DEF-W3-002 (harness) — Fixed.
- **P3:** DEF-W3-006 "retry after 0 s" on non-429 refusals · DEF-W3-007 duplicate `/v1/bars` + no loading cue in API-mode 16-layout · DEF-W3-008 quadratic drawings import (5 000 → 4.3 s) · DEF-W3-009 version strings disagree · DEF-W3-010 early-413 socket reset (informational).

## 6. Definition of Done (Part K) — QA view

| # | Item | QA position |
|---|---|---|
| 1 | Independent of RADAR BOURSE | Browser verified |
| 2 | 24 owner dimensions traced | Not re-audited this wave (docs/benchmark/OWNER_MATRIX_MAPPING.md owned by A2); no sign-off given here |
| 3 | Construction semantics | Tested (chart-core + reference suite 668); rendering Browser verified |
| 4–5 | Real browser rendering; core workflows usable | Browser verified (desktop 1440×900 + mobile emulation 390×844) |
| 6–7 | Deterministic indicators/strategies; reproducible backtest/WFO | Tested (A4/A5 suites green); UI Browser verified |
| 8 | Watchlists, screener, alerts, import/export | Browser verified with open P2s (DEF-W3-004/005) |
| 9–10 | Windows / Android target acceptance | Owner-gated / Blocked |
| 11 | Persian RTL + Iranian market | Browser verified |
| 12–13 | AI analysis honest; strategy generation gated + approvals | Browser verified (SoD with distinct principals) |
| 14–17 | Research loop, orchestration, external intel, product intelligence | Tested by A5 suites (green here); not exploratory-tested by QA this wave |
| 18 | Security, reliability, performance evidence | Tested + reproducible scripts; perf Provisional |
| 19 | Docs reflect GitHub state | Blocked — no push, so GitHub state cannot be verified |
| 20 | QA sign-off per dimension | Given only for rows marked Browser verified above, subject to the open P2s |
| 21 | Owner-gated items not shown complete | Verified in UI (all gates «بسته»; no "verified/live" label seen) |

## 7. Notes, assumptions, side effects

- Exploratory servers (web :46183, API :46782, root-e2e :46181/:46781 and :46173/:46765) used temp data dirs under `/tmp/a6w3` and `/tmp/radar-e2e-data`; `PYTHONDONTWRITEBYTECODE=1` on the exploratory API. `upstream/shekar-saham` untouched (`verify_import ok=True`).
- `apps/web/node_modules` installed in this worktree via `npm ci` (gitignored) — it was missing.
- My exploratory probe for the «چرا؟» panel used a guessed selector and captured nothing; that flow is credited to the wave2-ai E2E that passed in this run, not to exploratory QA.
- DEF-W3-007 timing figures depend on loopback + 2-CPU sandbox; the duplicate-fetch observation does not.
