/**
 * Iranian official public holidays — declared, versioned, PROVISIONAL dataset.
 *
 * Why provisional: the lunar (Hijri Qamari) holidays in the official calendar
 * are computed in advance; the actual day can shift by ±1 after moon sighting
 * is announced, and the exchanges may announce ad-hoc closures (e.g. the 1405
 * wartime closure) that are NOT in this file. A day outside COVERAGE is never
 * treated as "known not to be a holiday" — callers get coverage=false.
 *
 * Source (both years): the official calendar "تقویم رسمی کشور", extracted by
 * the Calendar Center of the Institute of Geophysics, University of Tehran,
 * approved by the Public Culture Council:
 *   1405: https://calendar.ut.ac.ir/documents/2139738/7092644/Calendar-1405.pdf
 *   1404: https://calendar.nagsh.ir/wp-content/uploads/2024/11/Taghvim-1404.pdf
 * Transcribed via the holiday lists at https://www.bahesab.ir/time/1405 and
 * https://www.bahesab.ir/time/1404 (retrieved 2026-12-12; 26 days each, matching
 * the count stated by the sources).
 */

export const IR_HOLIDAYS_VERSION = 'IR_OFFICIAL_HOLIDAYS@1404-1405.r1';
export const IR_HOLIDAYS_STATUS = 'PROVISIONAL';
export const IR_HOLIDAYS_SOURCE = Object.freeze({
  authority: 'Calendar Center, Institute of Geophysics, University of Tehran (official calendar)',
  urls: [
    'https://calendar.ut.ac.ir/documents/2139738/7092644/Calendar-1405.pdf',
    'https://calendar.nagsh.ir/wp-content/uploads/2024/11/Taghvim-1404.pdf',
    'https://www.bahesab.ir/time/1405',
    'https://www.bahesab.ir/time/1404',
  ],
  retrieved: '2026-12-12',
});
/** Jalali years whose holidays are fully declared here. */
export const IR_HOLIDAYS_COVERAGE = Object.freeze([1404, 1405]);

/** [jalali 'YYYY/MM/DD', Persian title, kind] — kind: solar | lunar (lunar = moon-sighting dependent). */
const RAW = [
  // 1404
  ['1404/01/01', 'آغاز نوروز', 'solar'],
  ['1404/01/02', 'عید نوروز - شهادت حضرت علی (ع)', 'lunar'],
  ['1404/01/03', 'عید نوروز', 'solar'],
  ['1404/01/04', 'عید نوروز', 'solar'],
  ['1404/01/11', 'عید سعید فطر', 'lunar'],
  ['1404/01/12', 'روز جمهوری اسلامی - تعطیل عید فطر', 'lunar'],
  ['1404/01/13', 'روز طبیعت', 'solar'],
  ['1404/02/04', 'شهادت امام جعفر صادق (ع)', 'lunar'],
  ['1404/03/14', 'رحلت امام خمینی', 'solar'],
  ['1404/03/15', 'قیام ۱۵ خرداد', 'solar'],
  ['1404/03/16', 'عید سعید قربان', 'lunar'],
  ['1404/03/24', 'عید سعید غدیر خم', 'lunar'],
  ['1404/04/14', 'تاسوعای حسینی', 'lunar'],
  ['1404/04/15', 'عاشورای حسینی', 'lunar'],
  ['1404/05/23', 'اربعین حسینی', 'lunar'],
  ['1404/05/31', 'رحلت رسول اکرم (ص) - شهادت امام حسن مجتبی (ع)', 'lunar'],
  ['1404/06/02', 'شهادت امام رضا (ع)', 'lunar'],
  ['1404/06/10', 'شهادت امام حسن عسکری (ع)', 'lunar'],
  ['1404/06/19', 'ولادت رسول اکرم (ص) - ولادت امام جعفر صادق (ع)', 'lunar'],
  ['1404/09/03', 'شهادت حضرت فاطمه زهرا (س)', 'lunar'],
  ['1404/10/13', 'ولادت امام علی (ع)', 'lunar'],
  ['1404/10/27', 'مبعث رسول اکرم (ص)', 'lunar'],
  ['1404/11/15', 'ولادت حضرت قائم (عج)', 'lunar'],
  ['1404/11/22', 'پیروزی انقلاب اسلامی', 'solar'],
  ['1404/12/20', 'شهادت حضرت علی (ع)', 'lunar'],
  ['1404/12/29', 'روز ملی شدن صنعت نفت', 'solar'],
  // 1405
  ['1405/01/01', 'آغاز نوروز - عید سعید فطر', 'solar'],
  ['1405/01/02', 'عید نوروز - تعطیل عید فطر', 'solar'],
  ['1405/01/03', 'عید نوروز', 'solar'],
  ['1405/01/04', 'عید نوروز', 'solar'],
  ['1405/01/12', 'روز جمهوری اسلامی', 'solar'],
  ['1405/01/13', 'روز طبیعت', 'solar'],
  ['1405/01/25', 'شهادت امام جعفر صادق (ع)', 'lunar'],
  ['1405/03/06', 'عید سعید قربان', 'lunar'],
  ['1405/03/14', 'رحلت امام خمینی - عید غدیر خم', 'solar'],
  ['1405/03/15', 'قیام ۱۵ خرداد', 'solar'],
  ['1405/04/03', 'تاسوعای حسینی', 'lunar'],
  ['1405/04/04', 'عاشورای حسینی', 'lunar'],
  ['1405/05/13', 'اربعین حسینی', 'lunar'],
  ['1405/05/21', 'رحلت رسول اکرم (ص) - شهادت امام حسن مجتبی (ع)', 'lunar'],
  ['1405/05/22', 'شهادت امام رضا (ع)', 'lunar'],
  ['1405/05/30', 'شهادت امام حسن عسکری (ع)', 'lunar'],
  ['1405/06/08', 'ولادت رسول اکرم (ص) - ولادت امام جعفر صادق (ع)', 'lunar'],
  ['1405/08/22', 'شهادت حضرت فاطمه زهرا (س)', 'lunar'],
  ['1405/10/02', 'ولادت امام علی (ع)', 'lunar'],
  ['1405/10/16', 'مبعث رسول اکرم (ص)', 'lunar'],
  ['1405/11/04', 'ولادت حضرت قائم (عج)', 'lunar'],
  ['1405/11/22', 'پیروزی انقلاب اسلامی', 'solar'],
  ['1405/12/09', 'شهادت حضرت علی (ع)', 'lunar'],
  ['1405/12/19', 'عید سعید فطر', 'lunar'],
  ['1405/12/20', 'تعطیل عید فطر', 'lunar'],
  ['1405/12/29', 'روز ملی شدن صنعت نفت', 'solar'],
];

export const IR_HOLIDAYS = Object.freeze(RAW.map(([date, titleFa, kind]) => Object.freeze({ date, titleFa, kind })));
const BY_DATE = new Map(IR_HOLIDAYS.map((h) => [h.date, h]));

const key = (jy, jm, jd) => `${jy}/${String(jm).padStart(2, '0')}/${String(jd).padStart(2, '0')}`;

/** {holiday: entry|null, coverage: boolean} for a Jalali civil date. */
export function iranHolidayOn(jy, jm, jd) {
  return { holiday: BY_DATE.get(key(jy, jm, jd)) ?? null, coverage: IR_HOLIDAYS_COVERAGE.includes(jy) };
}
