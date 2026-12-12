/**
 * chart-core engine worker for the Python chart API.
 *
 * Protocol: one JSON request per stdin line, one JSON response per stdout line.
 *   request  {"id": n, "op": "<name>", "args": {...}}
 *   response {"id": n, "ok": true, "result": ...} | {"id": n, "ok": false, "error": {"code","message"}}
 *
 * Only the operations in OPS can run. There is no eval, no dynamic import of
 * caller-supplied paths, no network and no filesystem write.
 */
import readline from 'node:readline';
import * as core from '../../../packages/chart-core/src/index.js';

const master = new core.InstrumentMaster(core.INSTRUMENT_FIXTURES);

function refusal(code, message, extra = {}) {
  const err = new Error(message);
  err.code = code;
  err.extra = extra;
  return err;
}

/** Map library errors to the API's typed refusal codes. */
function classify(err) {
  if (err.code && typeof err.code === 'string' && /^[A-Z_]+$/.test(err.code)) {
    const map = {
      INSTRUMENT_NOT_FOUND: 'UNKNOWN_INSTRUMENT',
      INSTRUMENT_AMBIGUOUS: 'AMBIGUOUS_INSTRUMENT',
      CALENDAR_UNKNOWN: 'UNKNOWN_CALENDAR',
      CALENDAR_PARSE: 'INVALID_INPUT',
      CALENDAR_INVALID: 'INVALID_INPUT',
      CALENDAR_OUT_OF_RANGE: 'INVALID_INPUT',
      CALENDAR_RANGE: 'RANGE_TOO_LARGE',
      UNSUPPORTED_TIMEFRAME: 'UNSUPPORTED_TIMEFRAME',
    };
    return map[err.code] ?? err.code;
  }
  if (err.name === 'TimeframeError') return 'UNSUPPORTED_TIMEFRAME';
  if (err.name === 'IndicatorError') return 'INVALID_INPUT';
  if (err.name === 'ConstructionError') return 'INVALID_INPUT';
  if (err.name === 'InstrumentError') return 'INVALID_INPUT';
  return 'ENGINE_ERROR';
}

const instrumentView = (i) => ({ ...i, aliases: [...(i.aliases ?? [])] });

export const OPS = {
  'meta': () => ({ engine: '@radar/chart-core', version: '0.1.0', ops: Object.keys(OPS) }),
  'instruments.list': ({ market } = {}) => master.list({ market: market || undefined }).map(instrumentView),
  'instruments.get': ({ id }) => instrumentView(master.resolve(id)),
  'instruments.search': ({ q, market, limit = 20 }) => master.search(q, { market: market || undefined, limit }).map((r) => ({ score: r.score, instrument: instrumentView(r.instrument) })),
  'calendars.list': () => core.listMarketCalendars(),
  'calendars.get': ({ id }) => core.getMarketCalendar(id),
  'calendars.days': ({ id, from, to }) => core.listTradingDays(id, from, to).length > 4000 ? (() => { throw refusal('RANGE_TOO_LARGE', 'max 4000 days'); })() : core.listTradingDays(id, from, to),
  'calendars.status': ({ id, date }) => ({ ...core.tradingDayStatus(id, date), windows: core.sessionWindows(id, date) }),
  'jalali.fromGregorian': ({ date }) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
    if (!m) throw refusal('INVALID_INPUT', 'gregorian must be YYYY-MM-DD');
    const j = core.toJalali(Number(m[1]), Number(m[2]), Number(m[3]));
    return { gregorian: date, jalali: `${j.jy}/${String(j.jm).padStart(2, '0')}/${String(j.jd).padStart(2, '0')}`, ...j, weekdayFa: core.WEEKDAYS_FA[core.jalaliWeekday(j.jy, j.jm, j.jd)], leapYear: core.isJalaliLeapYear(j.jy) };
  },
  'jalali.toGregorian': ({ date }) => {
    const j = core.parseJalali(date);
    const g = core.toGregorian(j.jy, j.jm, j.jd);
    const gregorian = `${g.gy}-${String(g.gm).padStart(2, '0')}-${String(g.gd).padStart(2, '0')}`;
    return { gregorian, jalali: `${j.jy}/${String(j.jm).padStart(2, '0')}/${String(j.jd).padStart(2, '0')}`, ...j, weekdayFa: core.WEEKDAYS_FA[core.jalaliWeekday(j.jy, j.jm, j.jd)], leapYear: core.isJalaliLeapYear(j.jy) };
  },
  'bars.synthetic': ({ instrument, timeframe = '1D', from, to, seed = 7, startPrice = 1000 }) => {
    const inst = master.resolve(instrument);
    return core.priceLimitedSeries(inst, { from, to, timeframe, seed, startPrice });
  },
};

export function register(name, fn) {
  OPS[name] = fn;
}

// Optional op modules (constructions, timeframes, indicators) register themselves.
for (const mod of ['./ops-quant.mjs']) {
  try {
    const m = await import(mod);
    m.install?.(register, core, refusal);
  } catch (err) {
    if (err.code !== 'ERR_MODULE_NOT_FOUND') throw err;
  }
}

export async function handle(line) {
  let req;
  try {
    req = JSON.parse(line);
  } catch {
    return { id: null, ok: false, error: { code: 'INVALID_INPUT', message: 'request is not JSON' } };
  }
  const fn = Object.prototype.hasOwnProperty.call(OPS, req.op) ? OPS[req.op] : null;
  if (!fn) return { id: req.id ?? null, ok: false, error: { code: 'UNKNOWN_OPERATION', message: `unknown op ${req.op}` } };
  try {
    return { id: req.id, ok: true, result: await fn(req.args ?? {}) };
  } catch (err) {
    return { id: req.id, ok: false, error: { code: classify(err), message: String(err.message ?? err), ...(err.extra ? { detail: err.extra } : {}) } };
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  // Strictly sequential: responses leave in request order.
  let chain = Promise.resolve();
  rl.on('line', (line) => {
    if (!line.trim()) return;
    chain = chain.then(async () => {
      const res = await handle(line);
      process.stdout.write(`${JSON.stringify(res)}\n`);
    });
  });
}
