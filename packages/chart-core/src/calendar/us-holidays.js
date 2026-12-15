/**
 * NYSE full-day holidays and 13:00 ET early closes — declared, versioned
 * dataset used for the US index session calendar.
 *
 * Source: https://www.nyse.com/markets/hours-calendars (retrieved 2026-12-12),
 * which lists 2026, 2027 and 2028. Status PROVISIONAL: exchanges can add
 * closures (e.g. national days of mourning) that are not on the published list.
 */
export const NYSE_HOLIDAYS_VERSION = 'NYSE_HOLIDAYS@2026-2028.r1';
export const NYSE_HOLIDAYS_STATUS = 'PROVISIONAL';
export const NYSE_HOLIDAYS_SOURCE = Object.freeze({ url: 'https://www.nyse.com/markets/hours-calendars', retrieved: '2026-12-12' });
export const NYSE_HOLIDAYS_COVERAGE = Object.freeze([2026, 2027, 2028]);

export const NYSE_HOLIDAYS = Object.freeze([
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
  '2028-01-17', '2028-02-21', '2028-04-14', '2028-05-29', '2028-06-19', '2028-07-04', '2028-09-04', '2028-11-23', '2028-12-25',
]);

/** Early close at 13:00 ET. */
export const NYSE_EARLY_CLOSES = Object.freeze(['2026-11-27', '2026-12-24', '2027-11-26', '2028-07-03', '2028-11-24']);
