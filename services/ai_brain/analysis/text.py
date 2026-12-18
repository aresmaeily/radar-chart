"""Bilingual (Persian / English) narrative templates.

Every sentence the brain emits is produced here from a template and the
numbers already present in a claim's evidence. Templates never introduce a
number of their own. Persian output uses Persian digits.
"""

from __future__ import annotations

from datetime import datetime, timezone

_FA_DIGITS = str.maketrans("0123456789.-%", "۰۱۲۳۴۵۶۷۸۹٫−٪")


def fa(text: str) -> str:
    return text.translate(_FA_DIGITS)


def num(v: float) -> str:
    a = abs(v)
    if a >= 1000:
        s = f"{v:,.2f}"
    elif a >= 1:
        s = f"{v:.2f}"
    elif a == 0:
        s = "0"
    else:
        s = f"{v:.6g}"
    return s


def pct(v: float) -> str:
    return f"{v:.2f}%"


def when(t: int, scale: int) -> str:
    return datetime.fromtimestamp(t / scale, tz=timezone.utc).strftime("%Y-%m-%d %H:%M UTC")


T = {
    # observed facts
    "last_close": ("Last close on {tf} is {v} (bar {at}).", "آخرین قیمت پایانی در {tf} برابر {v} است (کندل {at})."),
    "window_range": (
        "Window of {n} bars spans {lo} (low) to {hi} (high).",
        "بازه‌ی {n} کندلی از کف {lo} تا سقف {hi} است.",
    ),
    "window_change": ("Close changed {p} across the window.", "قیمت پایانی در طول بازه {p} تغییر کرده است."),
    "input_indicator": (
        "Caller-supplied {name} reads {v} at {at}.",
        "اندیکاتور ارسالی {name} در {at} مقدار {v} را نشان می‌دهد.",
    ),
    # metrics
    "swing_highs": (
        "Last two confirmed swing highs on {tf}: {a} then {b} ({tag}).",
        "دو سقف چرخشی تأییدشده‌ی اخیر در {tf}: {a} و سپس {b} ({tag}).",
    ),
    "swing_lows": (
        "Last two confirmed swing lows on {tf}: {a} then {b} ({tag}).",
        "دو کف چرخشی تأییدشده‌ی اخیر در {tf}: {a} و سپس {b} ({tag}).",
    ),
    "ema": ("EMA20 = {a}, EMA50 = {b} on {tf}.", "میانگین نمایی ۲۰ = {a} و ۵۰ = {b} در {tf}."),
    "rsi": ("RSI(14) = {v} on {tf}.", "RSI(14) در {tf} برابر {v} است."),
    "macd": (
        "MACD(12,26,9) histogram = {v} (previous bar {p}).",
        "هیستوگرام MACD(12,26,9) برابر {v} است (کندل قبل {p}).",
    ),
    "atr": (
        "ATR(14) = {v} ({p} of price), percentile {r} of its own window history.",
        "ATR(14) برابر {v} ({p} از قیمت) و در صدک {r} تاریخچه‌ی خودش است.",
    ),
    "rv": ("20-bar realised volatility of log returns = {p} per bar.", "نوسان تحقق‌یافته‌ی ۲۰ کندلی بازده لگاریتمی = {p} در هر کندل."),
    "volume_ratio": (
        "Last volume is {r}x its 20-bar average ({v} vs {m}).",
        "حجم آخرین کندل {r} برابر میانگین ۲۰ کندلی است ({v} در برابر {m}).",
    ),
    "obv": (
        "Over 20 bars close moved {pc} while OBV moved {ob}.",
        "در ۲۰ کندل اخیر قیمت {pc} و OBV به اندازه‌ی {ob} حرکت کرده است.",
    ),
    "level": (
        "{side_en} at {v} from {method_en} ({n} touch(es)).",
        "{side_fa} در {v} بر پایه‌ی {method_fa} ({n} برخورد).",
    ),
    "vp": (
        "Volume-profile point of control: {lo}–{hi} holds {s} of window volume.",
        "نقطه‌ی کنترل پروفایل حجم: ناحیه‌ی {lo} تا {hi} شامل {s} از حجم بازه است.",
    ),
    # interpretations
    "structure_up": ("Structure reads as an uptrend on {tf} (higher highs and higher lows).", "ساختار {tf} صعودی است (سقف‌ها و کف‌های بالاتر)."),
    "structure_down": ("Structure reads as a downtrend on {tf} (lower highs and lower lows).", "ساختار {tf} نزولی است (سقف‌ها و کف‌های پایین‌تر)."),
    "structure_range": ("Structure on {tf} is mixed/range-bound ({h} with {l}).", "ساختار {tf} خنثی/رنج است ({h} همراه با {l})."),
    "ema_up": ("EMA20 above EMA50: trend-following bias is bullish on {tf}.", "EMA20 بالای EMA50 است: سوگیری روندی در {tf} صعودی است."),
    "ema_down": ("EMA20 below EMA50: trend-following bias is bearish on {tf}.", "EMA20 زیر EMA50 است: سوگیری روندی در {tf} نزولی است."),
    "ema_flat": ("EMA20 equals EMA50: no trend-following bias on {tf}.", "EMA20 و EMA50 برابرند: سوگیری روندی در {tf} وجود ندارد."),
    "rsi_ob": ("RSI above 70: momentum is stretched (overbought zone).", "RSI بالای ۷۰: مومنتوم کشیده شده است (ناحیه‌ی اشباع خرید)."),
    "rsi_os": ("RSI below 30: momentum is depressed (oversold zone).", "RSI زیر ۳۰: مومنتوم ضعیف است (ناحیه‌ی اشباع فروش)."),
    "rsi_bull": ("RSI above 50: momentum leans positive.", "RSI بالای ۵۰: مومنتوم متمایل به مثبت است."),
    "rsi_bear": ("RSI below 50: momentum leans negative.", "RSI زیر ۵۰: مومنتوم متمایل به منفی است."),
    "rsi_mid": ("RSI at 50: momentum is neutral.", "RSI روی ۵۰: مومنتوم خنثی است."),
    "macd_pos": ("MACD histogram positive and {dir_en}.", "هیستوگرام MACD مثبت و {dir_fa} است."),
    "macd_neg": ("MACD histogram negative and {dir_en}.", "هیستوگرام MACD منفی و {dir_fa} است."),
    "vol_compressed": ("Volatility regime is compressed relative to this window.", "رژیم نوسان نسبت به این بازه فشرده است."),
    "vol_normal": ("Volatility regime is normal relative to this window.", "رژیم نوسان نسبت به این بازه عادی است."),
    "vol_elevated": ("Volatility regime is elevated relative to this window.", "رژیم نوسان نسبت به این بازه بالاست."),
    "volume_above": ("Participation is above average on the last bar.", "مشارکت در آخرین کندل بالاتر از میانگین است."),
    "volume_below": ("Participation is below average on the last bar.", "مشارکت در آخرین کندل کمتر از میانگین است."),
    "volume_near": ("Participation is near average on the last bar.", "مشارکت در آخرین کندل نزدیک میانگین است."),
    "mtf_agree": ("Timeframes agree on direction ({detail}).", "تایم‌فریم‌ها در جهت هم‌راستا هستند ({detail})."),
    "mtf_disagree": ("Timeframes disagree on direction ({detail}).", "تایم‌فریم‌ها در جهت اختلاف دارند ({detail})."),
    "mtf_partial": ("Timeframes partially agree ({detail}).", "تایم‌فریم‌ها تا حدی هم‌راستا هستند ({detail})."),
    "regime": ("Regime summary: {label_en}.", "جمع‌بندی رژیم بازار: {label_fa}."),
    # scenarios
    "scn_bull_cond": ("Bullish case holds while closes stay above support {v}.", "سناریوی صعودی تا زمانی معتبر است که قیمت پایانی بالای حمایت {v} بماند."),
    "scn_bull_inv": ("Invalidated by a close below {v}.", "با بسته شدن قیمت زیر {v} باطل می‌شود."),
    "scn_bear_cond": ("Bearish case holds while closes stay below resistance {v}.", "سناریوی نزولی تا زمانی معتبر است که قیمت پایانی زیر مقاومت {v} بماند."),
    "scn_bear_inv": ("Invalidated by a close above {v}.", "با بسته شدن قیمت بالای {v} باطل می‌شود."),
    # conflicts
    "cf_momentum": ("Conflict: {a} while {b}.", "تعارض: {a_fa} در حالی که {b_fa}."),
    # uncertainty
    "u_synthetic": (
        "Input series is SYNTHETIC_OR_PAPER: nothing here describes a real market.",
        "سری ورودی ساختگی/کاغذی است: هیچ‌کدام از این موارد بازار واقعی را توصیف نمی‌کند.",
    ),
    "u_user_import": (
        "Input series is USER_IMPORTED and unverified by a provider.",
        "سری ورودی توسط کاربر وارد شده و توسط تأمین‌کننده تأیید نشده است.",
    ),
    "u_short": ("Only {n} bars before the cutoff; several analyzers abstained.", "فقط {n} کندل تا زمان برش موجود است؛ چند تحلیلگر نظری نداده‌اند."),
    "u_structure": ("Not enough confirmed swings on {tf} to classify structure.", "چرخش تأییدشده‌ی کافی در {tf} برای تعیین ساختار وجود ندارد."),
    "u_volume": ("Volume is missing or zero in the last 20 bars; volume analysis abstained.", "حجم در ۲۰ کندل اخیر موجود نیست یا صفر است؛ تحلیل حجم انجام نشد."),
    "u_levels": ("No support/resistance level could be derived from the data; no scenario is offered.", "هیچ سطح حمایت/مقاومتی از داده‌ها استخراج نشد؛ سناریویی ارائه نمی‌شود."),
    "u_mtf": ("Fewer than two timeframes could be classified; no MTF comparison.", "کمتر از دو تایم‌فریم قابل تعیین بود؛ مقایسه‌ی چندزمانی انجام نشد."),
    "u_tf_unknown": ("Timeframe {tf} has no fixed duration; its bar closure cannot be verified, so it was not used.", "تایم‌فریم {tf} مدت ثابتی ندارد؛ بسته شدن کندل‌هایش قابل تأیید نیست و استفاده نشد."),
    "u_cutoff_drop": ("{n} bar(s) after the data cutoff were ignored (no look-ahead).", "{n} کندل پس از زمان برش داده نادیده گرفته شد (بدون نگاه به آینده)."),
    "u_htf_open": ("{n} {tf} bar(s) not yet closed at the cutoff were ignored.", "{n} کندل {tf} که تا زمان برش بسته نشده بود نادیده گرفته شد."),
    "u_question": (
        "Free-form questions need a language model, which is gated off (LLM_PROVIDER_ENABLED=0); only the structured analysis is provided.",
        "پاسخ به پرسش آزاد نیازمند مدل زبانی است که با دروازه‌ی حاکمیتی خاموش است؛ فقط تحلیل ساختاریافته ارائه می‌شود.",
    ),
    "u_fundamentals": (
        "No fundamentals or disclosures were supplied; this is a price/volume-only reading.",
        "داده‌ی بنیادی یا افشایی ارائه نشده است؛ این تحلیل فقط بر پایه‌ی قیمت و حجم است.",
    ),
    "u_indicator_empty": ("Caller-supplied {name} has no value at or before the cutoff.", "اندیکاتور ارسالی {name} تا زمان برش مقداری ندارد."),
    "header": (
        "{sym} · {tf} · data through {at} · trust {trust} · advisory only, not a recommendation.",
        "{sym} · {tf} · داده تا {at} · اعتبار {trust} · صرفاً مشورتی، نه توصیه‌ی معاملاتی.",
    ),
}


# --------------------------------------------------------------------------- 1.1 deep analyzers
PATTERN_NAMES = {
    "double_top": ("Double top", "سقف دوقلو"),
    "double_bottom": ("Double bottom", "کف دوقلو"),
    "head_and_shoulders": ("Head and shoulders", "سر و شانه"),
    "inverse_head_and_shoulders": ("Inverse head and shoulders", "سر و شانه‌ی معکوس"),
    "ascending_triangle": ("Ascending triangle", "مثلث صعودی"),
    "descending_triangle": ("Descending triangle", "مثلث نزولی"),
    "symmetrical_triangle": ("Symmetrical triangle", "مثلث متقارن"),
    "rising_wedge": ("Rising wedge", "کنج (گوه) صعودی"),
    "falling_wedge": ("Falling wedge", "کنج (گوه) نزولی"),
    "ascending_channel": ("Ascending channel", "کانال صعودی"),
    "descending_channel": ("Descending channel", "کانال نزولی"),
    "horizontal_channel": ("Horizontal channel", "کانال افقی"),
    "bull_flag": ("Bull flag", "پرچم صعودی"),
    "bear_flag": ("Bear flag", "پرچم نزولی"),
}
CANDLE_NAMES = {
    "doji": ("Doji", "دوجی"),
    "hammer": ("Hammer", "چکش"),
    "hanging_man": ("Hanging man", "مرد آویزان"),
    "shooting_star": ("Shooting star", "ستاره‌ی دنباله‌دار"),
    "inverted_hammer": ("Inverted hammer", "چکش معکوس"),
    "bullish_engulfing": ("Bullish engulfing", "پوشای صعودی"),
    "bearish_engulfing": ("Bearish engulfing", "پوشای نزولی"),
    "bullish_harami": ("Bullish harami", "هارامی صعودی"),
    "bearish_harami": ("Bearish harami", "هارامی نزولی"),
    "morning_star": ("Morning star", "ستاره‌ی صبحگاهی"),
    "evening_star": ("Evening star", "ستاره‌ی شامگاهی"),
    "inside_bar": ("Inside bar", "کندل درونی"),
    "bullish_marubozu": ("Bullish marubozu", "ماروبوزوی صعودی"),
    "bearish_marubozu": ("Bearish marubozu", "ماروبوزوی نزولی"),
}
BIAS = {"bullish": ("bullish", "صعودی"), "bearish": ("bearish", "نزولی"), "neutral": ("neutral", "خنثی")}
STATUS_T = {"forming": ("forming (not confirmed)", "در حال شکل‌گیری (تأییدنشده)"),
            "confirmed": ("confirmed by a close beyond its trigger", "با بسته شدن قیمت فراتر از نقطه‌ی ماشه تأیید شده")}

T.update({
    "pattern_geom": (
        "{name_en} geometry on {tf}: {geom}.",
        "هندسه‌ی {name_fa} در {tf}: {geom_fa}.",
    ),
    "pattern": (
        "{name_en} ({bias_en}) is {status_en} on {tf}; invalidated beyond {inv}.",
        "الگوی {name_fa} ({bias_fa}) در {tf} {status_fa} است؛ عبور از {inv} آن را باطل می‌کند.",
    ),
    "pattern_noinv": (
        "{name_en} ({bias_en}) is {status_en} on {tf}.",
        "الگوی {name_fa} ({bias_fa}) در {tf} {status_fa} است.",
    ),
    "candle_shape": (
        "Last candle: body {body}, range {rng}, upper wick {uw}, lower wick {lw}.",
        "آخرین کندل: بدنه {body}، دامنه {rng}، سایه‌ی بالا {uw}، سایه‌ی پایین {lw}.",
    ),
    "candle": (
        "Candlestick pattern on the last bar(s): {name_en} ({bias_en}); single-candle signals are weak evidence.",
        "الگوی شمعی در کندل(های) آخر: {name_fa} ({bias_fa})؛ سیگنال‌های شمعی شواهد ضعیفی هستند.",
    ),
    "div_metric": (
        "{osc} at price swing {kind_en}s: price {p1} → {p2}, {osc} {o1} → {o2}.",
        "{osc} در نقاط چرخش {kind_fa}: قیمت {p1} → {p2} و {osc} {o1} → {o2}.",
    ),
    "divergence": (
        "{label_en} divergence between price and {osc} ({bias_en}).",
        "واگرایی {label_fa} میان قیمت و {osc} ({bias_fa}).",
    ),
    "confluence_metric": (
        "Multi-timeframe confluence score = {score} across {n} timeframe(s) ({detail}).",
        "امتیاز هم‌گرایی چندزمانی = {score} در {n} تایم‌فریم ({detail}).",
    ),
    "confluence_strong_bull": ("Signals line up bullish across timeframes (strong confluence).", "سیگنال‌ها در تایم‌فریم‌ها هم‌راستای صعودی‌اند (هم‌گرایی قوی)."),
    "confluence_bull": ("Signals lean bullish across timeframes.", "سیگنال‌ها در مجموع متمایل به صعود هستند."),
    "confluence_mixed": ("Signals are mixed across timeframes (no confluence).", "سیگنال‌ها در تایم‌فریم‌ها متناقض‌اند (بدون هم‌گرایی)."),
    "confluence_bear": ("Signals lean bearish across timeframes.", "سیگنال‌ها در مجموع متمایل به نزول هستند."),
    "confluence_strong_bear": ("Signals line up bearish across timeframes (strong confluence).", "سیگنال‌ها در تایم‌فریم‌ها هم‌راستای نزولی‌اند (هم‌گرایی قوی)."),
    "adx_metric": (
        "ADX(14) = {adx} (+DI {pdi}, −DI {mdi}); 20-bar efficiency ratio = {er}.",
        "ADX(14) = {adx} (+DI {pdi}، −DI {mdi})؛ نسبت کارایی ۲۰ کندلی = {er}.",
    ),
    "regime_class": ("Regime class: {label_en}.", "کلاس رژیم: {label_fa}."),
    "risk_stop": (
        "Educational: an ATR stop {k}×ATR from the last close sits at {sl} for longs / {ss} for shorts (risk {rpu} per unit).",
        "آموزشی: حد ضرر مبتنی بر ATR به فاصله‌ی {k}×ATR از آخرین قیمت، برای خرید {sl} و برای فروش {ss} است (ریسک هر واحد {rpu}).",
    ),
    "risk_size": (
        "Educational sizing illustration: risking {rp} of an illustrative capital {cap} at that stop allows about {units} units (notional {notional}). Not advice.",
        "نمونه‌ی آموزشی اندازه‌ی موقعیت: با ریسک {rp} از سرمایه‌ی فرضی {cap} و همان حد ضرر، حدود {units} واحد (ارزش {notional}). توصیه نیست.",
    ),
    "risk_struct": (
        "Structural invalidation for longs: a close below support {v} (level-based, not ATR-based).",
        "ابطال ساختاری برای خرید: بسته شدن زیر حمایت {v} (بر پایه‌ی سطح، نه ATR).",
    ),
    "band": (
        "Daily price band (دامنه نوسان) {lo}–{hi} ({src}); close {c} sits at {pos} of the band, {du} below the upper limit.",
        "دامنه‌ی نوسان روزانه {lo} تا {hi} ({src_fa})؛ قیمت پایانی {c} در موقعیت {pos} از دامنه و {du} زیر سقف مجاز است.",
    ),
    "band_upper": ("Close is pressing the upper price limit.", "قیمت پایانی به سقف دامنه‌ی نوسان نزدیک است."),
    "band_lower": ("Close is pressing the lower price limit.", "قیمت پایانی به کف دامنه‌ی نوسان نزدیک است."),
    "band_mid": ("Close is inside the daily band, away from both limits.", "قیمت پایانی داخل دامنه و دور از سقف و کف مجاز است."),
    "queue_buy": (
        "Provisional heuristic: buy-queue risk (صف خرید) — close at the upper limit{locked_en}; {n} consecutive limit-up close(s). Liquidity may be one-sided.",
        "قاعده‌ی تجربی (موقت): ریسک صف خرید — بسته شدن روی سقف مجاز{locked_fa}؛ {n} بسته شدن متوالی روی سقف. نقدشوندگی ممکن است یک‌طرفه باشد.",
    ),
    "queue_sell": (
        "Provisional heuristic: sell-queue risk (صف فروش) — close at the lower limit{locked_en}; {n} consecutive limit-down close(s). Exiting may be hard.",
        "قاعده‌ی تجربی (موقت): ریسک صف فروش — بسته شدن روی کف مجاز{locked_fa}؛ {n} بسته شدن متوالی روی کف. خروج ممکن است دشوار باشد.",
    ),
    "session_phase": (
        "At the data cutoff the {cal} session phase is {phase} (calendar {ver}).",
        "در زمان برش داده، فاز جلسه‌ی معاملاتی {cal} برابر {phase} است (تقویم {ver}).",
    ),
    "u_session": ("Session phase not determined: {why}.", "فاز جلسه‌ی معاملاتی تعیین نشد: {why}."),
    "u_patterns": ("No chart pattern met its geometric rules in this window.", "هیچ الگوی نموداری در این بازه شرایط هندسی خود را برآورده نکرد."),
})

def render(key: str, **kw) -> tuple[str, str]:
    en, fa_t = T[key]
    kw_fa = {k: (fa(v) if isinstance(v, str) else v) for k, v in kw.items()}
    return en.format(**kw), fa_t.format(**kw_fa)
