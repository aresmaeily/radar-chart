# گزارش نهایی تحویل به مالک — رادار چارت (RADAR CHART)

| مورد | مقدار |
| --- | --- |
| تاریخ گزارش | چهارشنبه ۲۰۲۶-۱۲-۱۶ (۲۵ آذر ۱۴۰۵)، به وقت تهران |
| نوشته‌شده توسط | Agent 2 (پذیرش و مستندسازی) — فقط مستندات؛ هیچ کدی تغییر نکرد |
| مبنا | بخش L از `docs/execution/MASTER_EXECUTION_DIRECTIVE.md` |
| درخت ارزیابی‌شده | شاخهٔ `exec/master-directive-2026-12-11` در کامیت `1c4d0b5` (همهٔ موج‌ها ادغام شده، از جمله QA نهایی موج ۳) |
| اسناد همراه | `docs/acceptance/ACCEPTANCE_DASHBOARD.md` (وضعیت ۲۱ بند بخش K)، `docs/acceptance/ACCEPTANCE_EVIDENCE_INDEX.md` (فهرست شواهد، T-100)، `docs/acceptance/FEATURE_CHECKLIST.md` (مقایسه با TradingView و فراز) |

**واژگان وضعیت** (همان منشور؛ هیچ‌کدام معادل دیگری نیست): Implemented (پیاده‌سازی‌شده) · Tested (آزمون خودکار رفتار واقعی) · CI verified · Browser-device verified (در این گزارش همیشه یعنی Chromium بی‌سر روی سرور لینوکسی aarch64، نه گوشی یا ویندوز واقعی) · Blocked (مسدود) · Owner-gated (منوط به تصمیم/دسترسی مالک) · Provisional (موقت، تأییدنشده توسط مالک) · Unverified (تأییدنشده).

**درصد کلی تکمیل گزارش نمی‌شود**، چون مدل وزن‌دهی مصوب مالک وجود ندارد.

> **به‌روزرسانی تطبیق ۲۰۲۶-۱۲-۱۷ (Agent 2، موج ۴).** شاخهٔ `exec/master-directive-2026-12-11` اکنون در GitHub **منتشر شده** است: کامیت `717abe684185a107eae2ef4289b0a4f203d47e80` (کامیت `1c4d0b5` جدِّ آن است)، با **PR پیش‌نویس شمارهٔ ۳** <https://github.com/aresmaeily/radar-chart/pull/3> به `main` (ادغام‌نشده؛ ادغام تصمیم مالک است). دسترسی نوشتن برای `aresmaeily2` در ۲۰۲۶-۱۲-۱۷ داده شد؛ H-05 از نظر Push حل شد. CI روی `717abe6`: اجرای push شمارهٔ `49900976172` و اجرای pull_request شمارهٔ `49901006442`، هر کدام ۵ از ۵ کار موفق (pytest، آزمون‌های واحد chart-core و وب، دروازه‌های حاکمیتی، و آزمون پذیرش مرورگری ریشهٔ `e2e/`). بنابراین جمله‌های «هیچ چیزی CI verified نیست» و «Push نشده» در متن زیر **منسوخ** شده‌اند، جز برای آزمون‌های مرورگری `apps/web/e2e` که در CI اجرا نمی‌شوند و شاهد محلی روی SHA منتشرشده‌اند. `main` همچنان `f4728c6` است.
>
> **واژگان وضعیت:** واژه‌های این گزارش (Implemented، Tested، CI verified، Browser-device verified، Blocked، Owner-gated، Provisional، Unverified) توصیف‌گر شاهدند؛ **وضعیت رسمی** همان نُه وضعیت `docs/benchmark/STATUS.md` بخش ۱ است و نگاشت در بخش ۱a آمده (مثلاً Owner-gated ← `BLOCKED` با ذکر تصمیم مالک؛ Implemented + Tested روی SHA منتشرشده ← `IMPLEMENTED_TESTED`). اسناد مرجع: `docs/benchmark/STATUS.md`، `HANDOFF.md`، `RESULTS.md` (R-19 و R-20)، `TEST_PROTOCOL.md`، `FEATURE_INVENTORY.md`، `COMPETITIVE.md` و `docs/execution/RECONCILIATION_2026-12-17.md`.
>
> **شمارش ویژگی‌ها از روی کد (`717abe6`):** ۱۳ نوع نمودار در رابط، ۱۷ ابزار ترسیم، ۹ چیدمان (تا ۱۶ نمودار)، ۹ سرعت بازپخش، ۲۶ تایم‌فریم آماده، ۶۵ مشخصهٔ اندیکاتور (۶۴ پیاده‌شده + ۱ منوط به مالک) در chart-core و `/v1/indicators` — **پنجرهٔ اندیکاتور برنامهٔ وب فقط ۱۰ مورد را عرضه می‌کند**. ایراد تازه: DEF-W4-001 (آزمون گام‌به‌گام بازپخش با Shift+پیکان در ۳ اجرا از ۳ شکست خورد).

---

## ۱. خلاصهٔ اجرایی

- رادار چارت اکنون یک محصول مستقل از وب‌سایت رادار بورس است که در مرورگر واقعی (Chromium بی‌سر) **رسم می‌کند و کار می‌کند**: ۱۳ نوع نمودار، چیدمان تا ۱۶ نمودار، ۱۷ ابزار ترسیم با واگرد/ازنو، بازپخش با ۹ سرعت (از جمله روی رنکو، کاگی، P&F، رنج و لاین‌بریک)، تقویم جلالی روی محور و نشانگر، ارقام فارسی و جلسهٔ معاملاتی تهران.
- مغز هوش مصنوعی «حاکمیت‌شده» پیاده و آزموده شده است: هر ادعا شناسهٔ شاهد دارد، از داده‌های بعد از برش زمانی استفاده نمی‌کند، و وقتی ورودی یا LLM در دسترس نیست صادقانه امتناع می‌کند.
- بک‌تست، Walk-forward و Monte Carlo با موتور مستقل پیاده شده‌اند؛ با موتور بالادستی تا دقت 1e-12 برابرند و بررسی «نگاه به آینده» در آن‌ها اجباری است.
- امنیت: همهٔ یافته‌های بحرانی و High (SEC-001 تا SEC-004 و SEC-016) رفع و آزموده شده‌اند؛ تفکیک وظایف (نویسنده ≠ بازبین ≠ تأییدکننده) هم در API و هم در مرورگر تأیید شده است.
- ~~**هیچ چیزی CI verified نیست**، چون دسترسی Push وجود ندارد.~~ (منسوخ در ۲۰۲۶-۱۲-۱۷: شاخه در `717abe6` منتشر شد و CI شمارهٔ `49900976172` / `49901006442` موفق بود.) `main` در GitHub هنوز روی `f4728c6` (۲۰۲۶-۱۲-۱۰) است.
- ویندوز: پوستهٔ Electron روی لینوکس آزموده شده و فایل‌های ویندوزی ساخته شده‌اند، اما **روی هیچ ماشین ویندوزی اجرا نشده‌اند** (Owner-gated). اندروید: پروژه آماده است، اما ساخت APK **مسدود** است (JDK/SDK نیست) و آزمون روی دستگاه Owner-gated است.
- ایرادهای باز: P0 هیچ، P1 هیچ، P2 سه مورد، P3 پنج مورد (به‌اضافهٔ یک مورد اطلاعاتی). DEF-W3-003 تا DEF-W3-009 در ۲۰۲۶-۱۲-۱۶ رفع، با آزمون رگرسیون پوشش داده و در exec ادغام شدند (6bbbcba)؛ DEF-W3-010 مستند شد. مدرک: `docs/qa/DEFECTS.md`، `docs/qa/evidence/w3-fixes/`.

## ۲. وضعیت دقیق مخزن و شاخه

| مورد | مقدار |
| --- | --- |
| مخزن محصول | `aresmaeily/radar-chart` |
| شاخهٔ ادغام محلی | `exec/master-directive-2026-12-11` @ `1c4d0b5` (آخرین ادغام: «Merge agent6/qa-baseline (wave 3: final QA, harness fixes, DEF-W3)»، ۲۰۲۶-۱۲-۱۶) |
| وضعیت GitHub | `main` و `feat/radar-chart-three-phase-build` هر دو روی `f4728c6`؛ PR #1 و #2 در ۲۰۲۶-۱۲-۱۰ ادغام شده‌اند (`docs/architecture/REPOSITORY_FORENSICS.md`) |
| Push شده؟ | **خیر.** هیچ کامیتی بعد از `2ca488f` در GitHub نیست |
| مخزن مرجع بالادستی | `upstream/shekar-saham/` دست‌نخورده؛ `scripts/verify_import.py` → `entries=258 … ok=True` |
| شش دروازه | همه بسته: AI2_ENABLED، SCHEDULER_ENABLED، LIVE_MARKET_DATA_ENABLED، BROKER_ORDERS_ENABLED، EXTERNAL_NOTIFICATIONS_ENABLED، LLM_PROVIDER_ENABLED = 0 |

## ۳. کامیت‌های مبنا و نهایی

| نقش | SHA |
| --- | --- |
| آخرین وضعیت Push‌شده (GitHub) | `f4728c6` |
| مبنای دستور اجرایی | `2ca488f` (افزودن دستور اجرایی + رفع DEF-001) |
| ادغام موج ۱ | `7de1d52` (A2)، `40e8f0c` (A4)، `dabe14c` (A5)، `dbe84d0` (A3)، `6a1861c` (A6)، `ad17914` (حذف symlink تصادفی `.venv`) |
| ادغام موج ۲ | `5f7cacb` (A8)، `0162231` (A5)، `c1af88d` (A4)، `8f69049` (A8: SEC-016)، `d8830f9` (A3)، `46edfba` (A3b)، `facb579`، `0e96f27` (A7) |
| ادغام موج ۳ (نهایی ارزیابی‌شده) | `1c4d0b5` (A6: QA نهایی) |
| کامیت این گزارش | روی شاخهٔ `agent2/forensics` (SHA در پاسخ Agent 2 به هماهنگ‌کننده ذکر شده) |

## ۴. کارهای انجام‌شده در این مرحله (۲۰۲۶-۱۲-۱۱ تا ۲۰۲۶-۱۲-۱۶)

- **A2 (پزشکی قانونی مخزن و بنچمارک):** نگاشت ۲۴ بُعد مالک، ردیابی بالادستی (۳۰ قابلیت)، تحلیل شکاف، ثبت ۷۸ کار و گراف وابستگی، بنچمارک رقابتی v2.0.0 با ۱۷ منبع رسمی، و در این موج: داشبورد پذیرش، فهرست شواهد، چک‌لیست ویژگی و همین گزارش.
- **A3 (هستهٔ نمودار و تجربهٔ کاربری):** رفع P0 (`addSeries` نسخهٔ ۵ روی کتابخانهٔ ۴٫۲)، پوستهٔ فارسی‌محور RTL، ۱۷ ابزار ترسیم با آزمون موس واقعی، چیدمان‌های ۱ تا ۱۶، بازپخش ۹ سرعته و چندنموداره، تقویم جلالی واحد از chart-core، دسترس‌پذیری (WCAG AA)، چیدمان موبایل، اسکرین‌شات‌ها و راهنمای فارسی کاربر (`docs/product/USER_GUIDE.fa.md`).
- **A3b (یکپارچگی وب ↔ API ↔ AI):** کلاینت تایپ‌شدهٔ `/v1`، پنل‌های AI، طراح استراتژی، دیده‌بان، هشدار، غربالگر و بک‌تست؛ کلید API فقط در sessionStorage و فقط روی مسیرهای محافظت‌شده.
- **A4 (داده، بازار، API و کمّی):** تقویم جلالی و تقویم‌های TSE/IFB، کاتالوگ نمادها، API نسخهٔ ۱، ساخت‌های نموداری با معناشناسی آزموده، ۶۵ مشخصهٔ اندیکاتور (۶۴ پیاده + ۱ جایگاه منوط به مالک)، موتور بک‌تست/WF/Monte Carlo، هشدار و غربالگر، رفع ایراد موتور معلق، و بررسی نگاه‌به‌آینده.
- **A5 (مغز هوش مصنوعی):** AI-1 تحلیل نمودار مبتنی بر شاهد، هماهنگ‌کنندهٔ چندعاملی محدود، حافظهٔ پژوهشی زنجیرهٔ هش، طراح استراتژی، حلقهٔ پژوهش با «شکاک»، توضیح‌پذیری فارسی/انگلیسی، و درزهای AI-4 تا AI-7.
- **A6 (QA مستقل):** خط مبنا، مدل تهدید، کارایی، و در موج ۳ پذیرش نهایی روی ساخت ادغام‌شده: رفع دو ایراد ابزار آزمون، اجرای همهٔ مجموعه‌ها، آزمون اکتشافی و ثبت DEF-W3-001…010.
- **A7 (پلتفرم):** پوستهٔ Electron با پروکسی هم‌مبدأ و sidecar، PWA، پروژهٔ Capacitor اندروید با سخت‌سازی شبکه، فرایند انتشار و `make release-artifacts`.
- **A8 (امنیت):** نقش‌ها و اصل‌ها، ثبت شواهد صادرشده توسط سرور، مالکیت سرور بر اعتماد، محدودیت بدنه و نرخ، CSP، رفع SEC-016 روی مسیرهای `/v1/ai/*`.

## ۵. کارهای باقی‌مانده

- دور رفع ایراد DEF-W3-003 تا DEF-W3-009: انجام و ادغام شد (2026-12-16).
- Push و اجرای CI روی SHA نهایی (منوط به دسترسی مالک).
- نصب‌کنندهٔ ویندوز، امضا و آزمون روی ماشین ویندوز؛ ساخت APK/AAB و آزمون روی دستگاه اندروید.
- جریان MTF در مرورگر هیچ آزمون E2E ندارد.
- انواع نمودار جاافتاده (Step line، Line with markers، HLC area، Columns، High-low)، حالت‌های شروع بازپخش (تاریخ/تصادفی) و ذخیرهٔ نشست بازپخش، هشدار روی ترسیم، خروجی دادهٔ نمودار، چند چیدمان نام‌دار، سری تعدیل‌شدهٔ بورس.
- SEC-012 (سقف حجم CSV)، SEC-013 (امضای بسته‌ها، تصمیم مالک).
- بازبینی `docs/benchmark/OWNER_MATRIX_MAPPING.md` (نوشته‌شده روی `2ca488f`) و ردیف‌های OD-16…OD-24 مالک (ماتریس ناقص است).
- امضای QA به ازای هر بُعد مالک (فعلاً فقط به ازای «حوزه» داده شده).

## ۶. وضعیت ۲۴ بُعد مالک (مستند به شواهد، در `1c4d0b5`)

| بُعد | وضعیت | شواهد اصلی | شکاف / ایراد باز |
| --- | --- | --- | --- |
| D01 انواع نمودار | Implemented, Tested, Browser-device verified (۱۳ نوع) | `apps/web/e2e/chart-types.spec.mjs`؛ `tests/reference/test_constructions_reference.py` | ۵ نوع ساده و Footprint/TPO نیست؛ معناشناسی 10R منوط به مالک (OD-Q3) |
| D02 تایم‌فریم‌ها | Implemented, Tested, Browser-device verified (داخلی و سفارشی) | root E2E-04 | DEF-W3-003 (P2، رفع‌شده)؛ ثانیه/تیک بدون منبع داده امتناع می‌شود |
| D03 چندنموداری | Implemented, Tested, Browser-device verified (۱ تا ۱۶) | `apps/web/e2e/layouts.spec.mjs` | DEF-W3-007 (P3، رفع‌شده)؛ جداسازی پنجره/چندمانیتور Unverified |
| D04 ابزار ترسیم | Implemented, Tested, Browser-device verified (۱۷ ابزار) | `drawings-tools.spec.mjs`، `drawings-edit.spec.mjs` | DEF-W3-008 (P3، رفع‌شده) |
| D05 اندیکاتورها | Implemented, Tested (۶۴ + ۱ منوط به مالک؛ ۵۷۹ آزمون مرجع) | `tests/reference/test_indicators_reference.py`؛ root E2E-05 | `SUPPLY_DEMAND_HAGHIGHI` منوط به مالک |
| D06 اندیکاتور سفارشی/اسکریپت | Implemented, Tested (هستهٔ بسته‌ها) | `indicator-package.test.js` | IDE نیست؛ SEC-013 باز |
| D07 بازپخش | Implemented, Tested, Browser-device verified (۹ سرعت، چندنموداره، روی ساخت‌های مشتق) | `replay.spec.mjs` | ذخیرهٔ نشست و حالت شروع تاریخ/تصادفی نیست |
| D08 هشدار و پایش | Implemented, Tested, Browser-device verified (محلی + سرور) | `wave2-ai.spec.mjs`، `wave2-quant.spec.mjs` | DEF-W3-004 (P2، رفع‌شده)؛ ارسال بیرونی Owner-gated |
| D09 دیده‌بان و غربالگر | Implemented, Tested, Browser-device verified | `wave2-ai.spec.mjs`، `wave2-quant.spec.mjs` | DEF-W3-005 (P2، رفع‌شده) |
| D10 تحلیل چندزمانی | Implemented, Tested (واحد)؛ جریان مرورگر **Unverified** | `mtf.test.js`، `no-lookahead.test.js` | آزمون E2E برای پنل MTF نیست |
| D11 زبان اسکریپت استراتژی | Implemented, Tested (کامپایلر RSL-1 بالادستی، بدون eval/exec) | `tests/ai/test_strategy_designer.py` | ویرایشگر/IDE نیست |
| D12 بک‌تست | Implemented, Tested, Browser-device verified | `tests/quant/*`؛ `wave2-quant.spec.mjs` | پیش‌تنظیم کارمزد TSE/IFB **Provisional** |
| D13 Walk-forward و OOS | Implemented, Tested, Browser-device verified | `tests/quant/test_research.py` | — |
| D14 استحکام و ریسک | Implemented, Tested (Monte Carlo در API؛ اصلاح آزمون چندگانه در «شکاک») | `tests/quant/test_research.py`، `tests/ai/test_research_loop.py` | Monte Carlo در رابط کاربری نیست |
| D15 تحلیل نمودار با AI | Implemented, Tested, Browser-device verified (تحلیلگرهای قطعی) | `tests/ai/test_chart_analysis.py`، `test_deep_analysis.py`، `test_explain.py`؛ `wave2-ai.spec.mjs` | LLM منوط به مالک؛ ارزش پیش‌بینی الگوها Unverified؛ DEF-W3-006 (P3، رفع‌شده) |
| D16 طراح استراتژی AI | Implemented, Tested, Browser-device verified (با تفکیک وظایف) | `test_strategy_designer.py`، `test_sec016_ai_routes_authz.py` | — |
| D17 حلقهٔ پژوهش و حافظه | Implemented, Tested (API/واحد، فقط دادهٔ ساختگی) | `test_research_loop.py`، `test_memory.py`، `test_orchestrator.py` | دادهٔ واقعی منوط به G2؛ در مرورگر آزموده نشده |
| D18 اندروید | Implemented (پروژهٔ Capacitor، ۱۱ آزمون پیکربندی)؛ APK **Blocked**؛ دستگاه **Owner-gated** | `apps/android/test/*`؛ `docs/release/ANDROID_BUILD_AND_TEST_PLAN.md` | JDK/SDK و دستگاه لازم است |
| D19 ویندوز | Implemented، Tested روی لینوکس arm64 (۵۷ آزمون، Electron واقعی)؛ نصب‌کننده و ماشین هدف **Owner-gated** | `apps/desktop/test/*`؛ `docs/release/WINDOWS_INSTALL_TEST_PLAN.md` | DEF-W3-009 (P3، رفع‌شده) |
| D20 کارایی | اندازه‌گیری‌شده؛ آستانه‌ها **Provisional** | `docs/benchmark/PERFORMANCE_RESULTS.md` | آستانه‌ها نیاز به تأیید مالک (H-03)؛ DEF-W3-007/008 |
| D21 امنیت | Implemented, Tested, Browser-device verified | `tests/security/*`؛ `docs/security/THREAT_MODEL.md` | SEC-012، SEC-013، SEC-014 باز؛ DEF-W3-010 (اطلاعاتی) |
| D22 فارسی و بازار ایران | Implemented, Tested, Browser-device verified | `apps/web/e2e/persian.spec.mjs`؛ `tests/reference/test_jalali_reference.py`؛ `tests/quant/test_engine.py` | تعطیلات و کارمزدها **Provisional**؛ دادهٔ واقعی منوط به مالک؛ سری تعدیل‌شده نیست |
| D23 قابلیت اطمینان و صحت داده | Implemented, Tested, Browser-device verified (برچسب اعتماد، بازگشت هنگام قطع API، پایداری SQLite، بازیابی موتور) | `wave2-ai.spec.mjs` «API down»؛ `tests/product/test_engine_bridge_recovery.py`، `test_lifecycle_persistence.py` | DEF-W3-003 (تاریخ‌های ناممکن در دادهٔ ساختگی) |
| D24 ورود/خروج و مصنوعات پژوهشی | Implemented, Tested, Browser-device verified (JSON ترسیم و فضای کار، ورود CSV، تصویر PNG، run_id/digest) | `drawings-edit.spec.mjs`، `layouts.spec.mjs` | خروجی دادهٔ نمودار یافت نشد |

یادداشت: عنوان ابعاد همان ماتریس مالک v1.0.0 است. ردیف‌های مالک برای OD-16…OD-24 در سند موجود ناقص است؛ این ابعاد با بخش D دستور اجرایی نگاشت شده‌اند (OD-Q2).

## ۷. پیشرفت نقشهٔ راه AI (AI-1 تا AI-7)

| مرحله | وضعیت | شواهد |
| --- | --- | --- |
| AI-1 مغز مرکزی / تحلیل نمودار | Implemented, Tested, Browser-device verified (قطعی، مبتنی بر شاهد) | `tests/ai/test_chart_analysis.py`، `test_deep_analysis.py`، `test_explain.py` |
| AI-2 حلقهٔ پژوهش | Implemented, Tested روی دادهٔ ساختگی؛ اجرای روی دادهٔ واقعی **Owner-gated** (AI2_ENABLED=0، گذرگاه G2 رد نشده) | `test_research_loop.py` |
| AI-MA اجرای چندعاملی | Implemented, Tested | `test_orchestrator.py` |
| AI-3 حافظهٔ پژوهشی | Implemented, Tested | `test_memory.py` |
| AI-4 تولید حاکمیت‌شده | درز Implemented, Tested؛ قابلیت Provisional | `test_ai4_to_ai7_seams.py` |
| AI-5 هوش پیش‌دستانه | مشخصه و اجرای آزمایشی Implemented, Tested؛ اجرا **Owner-gated** (زمان‌بند و اعلان بسته) | همان |
| AI-6 هوش بیرونی/بنیادی | رجیستری منبع + قاعدهٔ دوکلیدی Implemented, Tested؛ واکشی **Owner-gated** | همان |
| AI-7 یادگیری مستمر / هوش محصول | طرح‌وارهٔ پیشنهاد Implemented, Tested؛ تغییر خودکار **ممنوع** | همان؛ `docs/ai/AI_GOVERNANCE_AND_GATES.md` |
| بازخورد پیش‌بینی ← نتیجه (E9) | Implemented, Tested (ثبت پیش از نتیجه، بلوغ، کالیبراسیون) | `test_memory.py` |

## ۸. معماری چندعاملی و توانایی‌های واقعی زمان اجرا

- **ساختار:** یک «فرماندار» (Governor) و یک هماهنگ‌کننده با حداکثر دو سطح، رجیستری بسته از عامل‌ها و ابزارها، موازی‌سازی محدود، بودجهٔ زمان/فراخوانی/تکرار، جداسازی خطا و تایم‌اوت، لغو، و کلید قطع (kill switch). عامل‌ها نمی‌توانند عامل تازه بسازند یا کار را واگذار کنند.
- **آنچه واقعاً اجرا می‌شود:** تحلیلگرهای قطعی، طراح استراتژی، بک‌تست واقعی از طریق hook موتور کمّی، «شکاک» و حافظهٔ زنجیرهٔ هش — همه روی دادهٔ ساختگی.
- **آنچه اجرا نمی‌شود:** هیچ LLM، هیچ دادهٔ بازار زنده، هیچ زمان‌بند، هیچ اعلان بیرونی، هیچ واکشی منبع بیرونی، هیچ سفارش کارگزاری (شش دروازه بسته).
- **دسترسی:** مسیرهای تغییردهندهٔ `/v1/ai/*` کلید API و نقش لازم دارند؛ هویت‌ها در سرور بسته می‌شوند (SEC-016).
- منبع: `docs/ai/AI_BRAIN_ARCHITECTURE.md`، `docs/ai/AI_CAPABILITY_MATRIX.md`، `REPORT_agent5.md`.

## ۹. وضعیت ساخت و پذیرش ویندوز و اندروید

| پلتفرم | ساخت | پذیرش روی سخت‌افزار هدف |
| --- | --- | --- |
| ویندوز | Electron 45.7.0: ۵۷/۵۷ آزمون روی لینوکس arm64 زیر Xvfb (sidecar واقعی و Electron واقعی). فایل‌های `RadarChart-0.2.0-win-x64-portable.exe` و `RadarChart-0.2.0-win-x64-unpacked.zip` به‌صورت cross-build ساخته شدند و `sha256sum -c` موفق بود. | **Owner-gated**: نصب‌کنندهٔ NSIS به Wine یا ویندوز نیاز دارد؛ گواهی امضای کد؛ آزمون نصب/ارتقا/بازگشت روی ماشین ویندوز هرگز انجام نشده است. |
| اندروید | Capacitor 8.7.1، پروژهٔ native ساخته و همگام شد، ۱۱/۱۱ آزمون پیکربندی (cleartext خاموش، NSC، CSP). | ساخت APK/AAB **Blocked** (`./gradlew --version` → `JAVA_HOME is not set`)؛ آزمون دستگاه **Owner-gated**. چیدمان موبایل فقط در شبیه‌سازی Chromium ۳۹۰×۸۴۴ تأیید شده است. |
| وب/PWA | قابلیت نصب، پوستهٔ آفلاین و کش‌نشدن API در Chromium تأیید شده است (`apps/web/e2e/pwa.spec.mjs`). | — |

## ۱۰. فرمان‌های آزمون و نتایج دقیق

اجرا روی ساخت ادغام‌شده (`0e96f27` + اصلاحات QA که در `1c4d0b5` ادغام شد)، به نقل از `docs/qa/FINAL_QA_REPORT.md` §2:

| مجموعه | فرمان | نتیجه |
| --- | --- | --- |
| یکپارچگی واردات | `.venv/bin/python scripts/verify_import.py` | `entries=258 text=249 binary=9 bytes=3797691 source_rehashed=0 ok=True` |
| پایتون (محصول + بالادستی) | `.venv/bin/python -m pytest -q -p no:cacheprovider tests upstream/shekar-saham/backend/tests` | **۱۹۹۰ موفق، ۲ ردشده، ۰ شکست** |
| chart-core | `cd packages/chart-core && npm test` | `# tests 178 # pass 178 # fail 0` |
| وب (واحد) | `cd apps/web && npm run build && npm test` | `built 50 files, 856.4 KiB` · `# tests 156 # pass 156 # fail 0` |
| حاکمیت | `.venv/bin/python scripts/check_governance.py .` | `gates closed: scanned 265 source files, no gate opened` |
| E2E وب (۱۵ فایل) | `E2E_DIST=… npx playwright test --config playwright.config.mjs` | **۹۲ موفق، ۱ ردشده** (شاخهٔ صداقت «بدون مسیر کمّی») |
| E2E مستقل QA | `cd e2e && npx playwright test` | **۳۶ از ۳۶ موفق** |
| دسکتاپ (A7) | `cd apps/desktop && node --test test/*.test.js` | ۵۷ موفق / ۰ شکست |
| اندروید (A7) | `cd apps/android && npm test` | ۱۱ موفق / ۰ شکست |

این گزارش مجموعه‌ها را دوباره اجرا نکرده است؛ ارقام از گزارش‌های ذکرشده نقل شده‌اند. فایل‌های ثبت: `docs/qa/evidence/web-e2e-wave3.txt`، `docs/qa/evidence/root-e2e-wave3.txt`.

## ۱۱. شناسه‌های اجرای CI و نتیجه

- **برای هیچ کامیتی از این دستور اجرایی CI اجرا نشده است** (Blocked: دسترسی Push نیست).
- تنها اجراهای موجود مربوط به وضعیت پیش از دستور اجرایی (`f4728c6`) هستند: `48503788309` (push main، موفق)، `48503786728` (pull_request، موفق)، `48503032767` (push، موفق). این‌ها هیچ‌چیز را دربارهٔ کار این مرحله ثابت نمی‌کنند.

## ۱۲. نتایج بنچمارک و محدودیت‌ها

| اندازه‌گیری | p50 / p95 (میلی‌ثانیه) |
| --- | --- |
| API درون‌فرایندی، ۱۰۰۰ میله | ۷٫۶۲ / ۸٫۰۰ |
| API از طریق HTTP، ۱۰۰۰ میله | ۶٫۷۴ / ۷٫۰۴ |
| رسم کتابخانه ۱k / ۱۰k / ۴۰k میله (p50) | ۳۱٫۳ / ۳۷٫۷ / ۱۰۷٫۱ |
| بالا آمدن برنامه تا آماده (فید ساختگی / API واقعی) | ۳۴۷ / ۳۶۳ · ۶۳۱ / ۷۷۸ |
| چیدمان ۱۶ نمودار تا رسم کامل (ساختگی / API) | ۵۰۵ / ۵۴۶ · ۲۵۰۱ / ۲۷۳۵ |

محدودیت‌ها: سرور ۲ هسته‌ای، Chromium بی‌سر با SwiftShader (بدون GPU)؛ همهٔ آستانه‌ها **Provisional**؛ زمان فریم بازپخش زیر بار، رشد حافظه و سخت‌افزار ویندوز/اندروید اندازه‌گیری نشده‌اند. منبع: `docs/benchmark/PERFORMANCE_RESULTS.md`، `docs/benchmark/evidence/wave3-*.json`.

مقایسهٔ ویژگی با رقبا (فقط بر پایهٔ واقعیت‌های مستند در `docs/benchmark/COMPETITIVE.md`، دسترسی ۲۰۲۶-۱۲-۱۲) در `docs/acceptance/FEATURE_CHECKLIST.md` آمده است. خلاصه:
- **برتری مستند:** بازپخش روی رنکو/کاگی/P&F/رنج/لاین‌بریک در برابر TradingView (که صفحهٔ رسمی‌اش می‌گوید این انواع با Bar Replay کار نمی‌کنند)؛ بررسی اجباری نگاه‌به‌آینده در برابر هشدار صرفاً توصیه‌ای TradingView؛ محور زمانی جلالی در برابر فراز (که جلالی را فقط هنگام hover نشان می‌دهد و Go-To آن میلادی است).
- **تمایز با وضعیت نامعلوم رقیب:** مغز AI حاکمیت‌شده با شناسهٔ شاهد/ادعا، چیدمان ۱۶ نمودار بدون سطح‌بندی اشتراک، قواعد بازار تهران، چرخهٔ عمر با تفکیک وظایف، حافظهٔ پژوهشی با منشأ.
- **عقب‌تر:** تعداد اندیکاتور (۶۴ در برابر +۴۰۰ / +۲۰۰)، انواع نمودار (۱۳ در برابر ۲۱ / ۱۷)، ابزار ترسیم (۱۷ در برابر +۹۰)، IDE اسکریپت، دادهٔ واقعی و سری تعدیل‌شدهٔ بورس، دادهٔ ثانیه‌ای/تیک، ارسال بیرونی هشدار (به‌دلیل دروازه)، اپ نصب‌شدنی پذیرفته‌شده روی ویندوز/اندروید.

## ۱۳. یافته‌های امنیت و حاکمیت

- **رفع‌شده و آزموده:** SEC-001 (بحرانی، چرخهٔ عمر ناشناس تا APPROVED)، SEC-002 (شواهد جعلی)، SEC-003 (اعتماد ادعایی کلاینت)، SEC-004 (مسیرهای ops بدون احراز)، SEC-005 (محدودیت بدنه ۱ مگابایت)، SEC-006 (orjson حذف شد)، SEC-009 (نوشتن در درخت بالادستی)، SEC-011 (CSP)، SEC-015 (محدودیت نرخ)، SEC-016 (مسیرهای `/v1/ai/*`)؛ SEC-010 برای `/docs` رفع شد و `/openapi.json` بنا به تصمیم عمومی است.
- **باز:** SEC-012 (سقف CSV)، SEC-013 (امضای بسته‌ها/فضای کار — تصمیم مالک)، SEC-014 (ممیزی کتابخانهٔ vendored، اطلاعاتی)، DEF-W3-010 (اطلاعاتی).
- **حاکمیت:** شش دروازه بسته (اسکنر + `/governance` + نمایش «بسته» در همهٔ پنل‌های AI)؛ همهٔ داده‌ها `SYNTHETIC_OR_PAPER`؛ `verified:true` از کلاینت با ۴۲۲ رد می‌شود.
- منبع: `docs/security/THREAT_MODEL.md`، `docs/security/SECURITY_FIXES.md`، `docs/qa/FINAL_QA_REPORT.md`.

### ایرادهای باز (از `docs/qa/DEFECTS.md`)

> همهٔ موارد زیر در 2026-12-16 رفع و با آزمون رگرسیون Tested شدند (DEF-W3-010 فقط مستند). جزئیات در `docs/qa/DEFECTS.md`.

| شناسه | شدت | شرح |
| --- | --- | --- |
| DEF-W3-003 | P2 | تایم‌فریم سفارشی بی‌سقف ← تاریخ‌های ناممکن در دادهٔ ساختگی؛ خطای مدیریت‌نشدهٔ جلالی برای ≥5000D |
| DEF-W3-004 | P2 | هشدار قیمت با سطح خالی/نامتناهی ساخته و فعال می‌شود |
| DEF-W3-005 | P2 | دیده‌بان نماد ناشناخته را می‌پذیرد (یکی با قیمت ساختگی) |
| DEF-W3-006 | P3 | پیام «تلاش دوباره پس از ۰ ثانیه» برای امتناع‌های غیر ۴۲۹ |
| DEF-W3-007 | P3 | چیدمان ۱۶ در حالت API: درخواست تکراری `/v1/bars` و نبود نشانگر بارگذاری |
| DEF-W3-008 | P3 | ورود ترسیم‌ها O(n²) و بدون سقف اندازه |
| DEF-W3-009 | P3 | ناهمخوانی رشته‌های نسخه (1.0.0 / 0.2.0 / 0.1.0) |
| DEF-W3-010 | P3 (اطلاعاتی) | قطع سوکت در ۴۱۳ زودهنگام برای کلاینت urllib پایتون |

P0: هیچ. P1: هیچ (DEF-W3-001 با آزمون بازگشتی در `ba1f8a5` رفع شد).

## ۱۴. تصمیم‌ها و دسترسی‌هایی که از مالک لازم است (Owner-gated)

| # | موضوع | چرا لازم است |
| --- | --- | --- |
| 1 | **دسترسی Push** به `aresmaeily/radar-chart` (H-05) | بدون آن هیچ CI، هیچ PR و هیچ «CI verified» ممکن نیست؛ بند ۱۹ بخش K مسدود است |
| 2 | **امضا و نصب ویندوز** (H-04): گواهی امضای کد + یک ماشین ویندوز (یا Wine) | برای نصب‌کنندهٔ NSIS و آزمون نصب/ارتقا/بازگشت (بند ۹) |
| 3 | **اندروید** (H-04): میزبان x86_64/macOS با JDK 21 و Android SDK 36، keystore، کانال انتشار، فهرست مجاز مبدأ API (`RADAR_ANDROID_API_ORIGINS`)، و حداقل یک دستگاه واقعی | برای ساخت APK/AAB و آزمون دستگاه (بند ۱۰، D18) |
| 4 | **منبع دادهٔ واقعی بازار** TSE/IFB (OD-Q4) | اکنون همه‌چیز ساختگی است؛ LIVE_MARKET_DATA_ENABLED بسته |
| 5 | **ارائه‌دهندهٔ LLM** | روایت آزاد/پرسش‌وپاسخ AI؛ LLM_PROVIDER_ENABLED بسته |
| 6 | **گذرگاه G2** | اجرای حلقهٔ پژوهش AI-2 روی دادهٔ واقعی؛ AI2_ENABLED بسته |
| 7 | **فایل LICENSE** (OD-Q6) | مخزن هنوز مجوز ندارد |
| 8 | **آستانه‌های کارایی** (H-03) | همهٔ اعداد کارایی Provisional هستند |
| 9 | **تصمیم خودبازبینی در نسخهٔ دسکتاپ محلی**: اصل `desktop-local` فعلاً فقط author+operator است | آیا یک کاربر تنهای محلی باید بتواند استراتژی خودش را بازبینی/تأیید کند؟ این با قاعدهٔ تفکیک وظایف در تضاد است و فقط مالک می‌تواند تصمیم بگیرد |
| 10 | ارائهٔ کامل ماتریس v1.0.0 (OD-Q2) و معناشناسی 10R (OD-Q3) | ردیف‌های OD-16…OD-24 ناقص است؛ 10R فعلاً امتناع می‌شود |
| 11 | تأمین اصل‌ها و چرخش کلیدها، پیش‌فرض‌های محدودیت نرخ، مدل امضای بسته‌ها (SEC-013)، تأیید کارمزدها و تقویم تعطیلات Provisional، و هر دروازهٔ دیگر (زمان‌بند، اعلان بیرونی، سفارش کارگزاری) | همه منوط به مالک‌اند و هیچ‌کدام کامل نمایش داده نشده‌اند |

## ۱۵. کارهای اجرایی بعدی (دقیق)

برای مالک:
1. دسترسی Push بدهید؛ سپس شاخهٔ `exec/master-directive-2026-12-11` (یا SHA پس از ادغام دور رفع ایراد) Push شود، یک PR به `main` باز شود و CI اجرا شود. شناسهٔ اجرای CI در `docs/acceptance/ACCEPTANCE_DASHBOARD.md` ثبت شود.
2. فایل LICENSE را انتخاب کنید.
3. برای ویندوز: گواهی امضا + ماشین ویندوز فراهم کنید؛ `make release-artifacts` روی آن اجرا و طبق `docs/release/WINDOWS_INSTALL_TEST_PLAN.md` نصب/ارتقا/بازگشت آزموده شود.
4. برای اندروید: میزبان با JDK 21 + SDK 36 و یک دستگاه فراهم کنید؛ طبق `docs/release/ANDROID_BUILD_AND_TEST_PLAN.md` ساخت و آزمون شود.
5. دربارهٔ اصل `desktop-local`، منبع داده، LLM، G2 و آستانه‌های کارایی تصمیم بگیرید.

برای تیم (بدون نیاز به مالک):
6. ادغام دور رفع ایراد DEF-W3-003…009، اجرای دوبارهٔ مجموعهٔ منشور و E2E کامل، و به‌روزرسانی `docs/qa/DEFECTS.md` و داشبورد پذیرش.
7. افزودن آزمون E2E برای پنل MTF.
8. همسان‌سازی رشتهٔ نسخه (DEF-W3-009) و قطعی‌کردن `generatedAt` در ساخت وب برای بازتولیدپذیری.
9. به‌روزرسانی `docs/benchmark/OWNER_MATRIX_MAPPING.md` با وضعیت موج ۳ و درخواست امضای QA به ازای هر بُعد.
10. SEC-012 (سقف CSV) و انواع نمودار جاافتاده، سپس حالت‌های شروع بازپخش و خروجی دادهٔ نمودار.

## ۱۶. پیوند به کامیت‌ها، گزارش‌ها و مصنوعات

- PRها: PR #1 و PR #2 (ادغام‌شده ۲۰۲۶-۱۲-۱۰، پیش از این دستور اجرایی). برای کار این مرحله هیچ PRی وجود ندارد (Push نیست).
- کامیت‌ها: بخش ۳ همین گزارش.
- گزارش عامل‌ها: `REPORT_agent2.md`، `REPORT_agent3.md`، `REPORT_agent3b.md`، `REPORT_agent4.md`، `REPORT_agent5.md`، `REPORT_agent6.md`، `REPORT_agent7.md`، `REPORT_agent8.md`.
- QA: `docs/qa/FINAL_QA_REPORT.md`، `docs/qa/DEFECTS.md`، `docs/qa/evidence/`.
- امنیت: `docs/security/THREAT_MODEL.md`، `docs/security/SECURITY_FIXES.md`، `docs/security/evidence/`.
- انتشار: `docs/release/*`، `CHANGELOG.md`، `scripts/release/release-artifacts.mjs` (مصنوعات در `dist-release/` که gitignore است و Push نشده).
- AI: `docs/ai/*`، از جمله `docs/ai/AI_BRAIN.fa.md`.
- پذیرش: `docs/acceptance/ACCEPTANCE_DASHBOARD.md`، `docs/acceptance/ACCEPTANCE_EVIDENCE_INDEX.md`، `docs/acceptance/FEATURE_CHECKLIST.md`.
- راهنمای کاربر: `docs/product/USER_GUIDE.fa.md`.

## ۱۷. آنچه پیاده‌سازی شده اما هنوز به‌طور مستقل تأیید نشده است

- **همه‌چیز از نظر CI** — هیچ کامیتی CI verified نیست.
- «Browser-device verified» فقط در Chromium بی‌سر روی سرور لینوکسی است؛ **هیچ گوشی، هیچ ویندوز واقعی و هیچ GPU** آزموده نشده است.
- فایل‌های ویندوزی ساخته شده‌اند اما هرگز روی ویندوز اجرا نشده‌اند؛ پروژهٔ اندروید هرگز به APK تبدیل نشده است.
- جریان MTF در مرورگر؛ حلقهٔ پژوهش، هماهنگ‌کنندهٔ چندعاملی و حافظه فقط از طریق API/آزمون واحد (نه رابط کاربری، و نه آزمون اکتشافی QA در موج ۳).
- ارزش پیش‌بینی الگوهای نموداری/شمعی و هیوریستیک صف خرید/فروش (Provisional، کالیبره‌نشده).
- کارمزدهای TSE/IFB، تقویم تعطیلات ۱۴۰۴–۱۴۰۵ و آستانه‌های کارایی (همه Provisional).
- درزهای AI-4 تا AI-7 (فقط درز و طرح‌واره؛ قابلیت کامل وجود ندارد).
- نگاشت ۲۴ بُعد مالک پس از موج ۳ دوباره توسط QA ممیزی نشده و امضای QA به ازای هر بُعد داده نشده است.
- رفع‌های DEF-W3-003…009 که در حال انجام‌اند، تا ادغام و آزمون مجدد اعتبار نمی‌گیرند.
