/**
 * D16 — screener custom columns, client side (pure; no DOM).
 *
 * Mirrors services/quant/screener.py `compile_columns`: the same catalog, limits,
 * rule ids and (Persian) messages, so a bad column is refused before any request
 * and the server refuses the same column the same way if it slips through. The
 * catalog published at GET /v1/screener/fields → `columns` is asserted equal to
 * COLUMN_CATALOG by the d16 e2e against the real chart_api.
 *
 * The expression is parsed by a small whitelist recursive-descent parser into a
 * plain AST used only for validation and reference extraction. Nothing here
 * evaluates user text: values are computed by the server.
 */

export const SCREENER_CONFIG_KEY = 'radar.screener.config';
export const SCREENER_CONFIG_VERSION = 1;

export const COLUMN_CATALOG = Object.freeze({
  max_columns: 10,
  max_expr_len: 160,
  max_label_len: 40,
  max_decimals: 6,
  name_pattern: '^[a-z][a-z0-9_]{1,23}$',
  types: Object.freeze(['number', 'percent', 'bool', 'text']),
  functions: Object.freeze({
    sma: { min: 1, max: 300, need: 'p', fa: 'میانگین متحرک ساده' },
    ema: { min: 1, max: 300, need: 'p', fa: 'میانگین متحرک نمایی' },
    rsi: { min: 2, max: 100, need: 'p+1', fa: 'شاخص قدرت نسبی' },
    atr: { min: 1, max: 100, need: 'p', fa: 'میانگین دامنه واقعی' },
    cci: { min: 2, max: 100, need: 'p', fa: 'شاخص کانال کالا' },
    williams_r: { min: 2, max: 100, need: 'p', fa: 'ویلیامز %R' },
    adx: { min: 2, max: 100, need: '2p', fa: 'شاخص میانگین جهت‌دار' },
    high: { min: 1, max: 300, need: 'p', fa: 'سقف p کندل' },
    low: { min: 1, max: 300, need: 'p', fa: 'کف p کندل' },
    avg_volume: { min: 1, max: 300, need: 'p', fa: 'میانگین حجم p کندل' },
    change_pct: { min: 1, max: 300, need: 'p+1', fa: 'درصد تغییر p کندل' },
  }),
  fields: Object.freeze(['avg_volume', 'close', 'dist_to_ceiling_pct', 'dist_to_floor_pct', 'in_buy_queue', 'in_sell_queue', 'industry', 'name',
    'near_buy_queue', 'near_sell_queue', 'pc', 'pcp', 'pl', 'plp', 'price', 'py', 'rsi', 'symbol', 'tmax', 'tmin', 'tvol', 'volume']),
  text_fields: Object.freeze(['industry', 'name', 'symbol']),
  bool_fields: Object.freeze(['in_buy_queue', 'in_sell_queue', 'near_buy_queue', 'near_sell_queue']),
  // DSL keywords + every upstream filter_dsl field/function + the column catalog + row keys.
  reserved: Object.freeze(['Buy_CountI', 'Buy_I_Volume', 'Buy_N_Volume', 'Sell_CountI', 'Sell_I_Volume', 'Sell_N_Volume', 'adx', 'and', 'atr', 'avg_volume',
    'big_player_bias', 'buy_per_capita', 'buy_power', 'bvol', 'cci', 'change_pct', 'close', 'contains', 'd_plus', 'debt_ratio', 'demand_pressure',
    'dist_to_ceiling_pct', 'dist_to_floor_pct', 'ema', 'entry_score', 'eps', 'exit_score', 'false', 'fund_score', 'fundamental_ok', 'golden_number',
    'grade', 'high', 'hot_buy_score', 'hot_net', 'hot_sell_score', 'hour_pattern', 'in', 'in_buy_queue', 'in_sell_queue', 'individual_net_value',
    'individual_net_volume', 'industry', 'instrument_id', 'is', 'is_strong_volume_spike', 'is_volume_spike', 'legal_to_individual', 'low', 'm_over_d',
    'm_plus', 'market', 'mid_player_bias', 'mv', 'name', 'near_buy_queue', 'near_sell_queue', 'none', 'not', 'or', 'pc', 'pcp', 'pd1', 'pe', 'pe_score',
    'pl', 'plp', 'po1', 'price', 'profit_growth', 'py', 'qd1', 'qo1', 'quality_score', 'queue_power', 'retail_bias', 'revenue_growth', 'roa', 'roe',
    'rsi', 'sell_per_capita', 'side', 'sma', 'smart_flow', 'supply_pressure', 'symbol', 'time', 'tmax', 'tmin', 'tno', 'true', 'tval', 'tvol',
    'value_ratio', 'volume', 'volume_ratio', 'watch_score', 'williams_r']),
});

/** Upstream filter_dsl fields that exist but need an admitted provider (Owner-gated). */
const GATED_FIELDS = new Set(COLUMN_CATALOG.reserved.filter((n) => !COLUMN_CATALOG.fields.includes(n)
  && !(n in COLUMN_CATALOG.functions) && !['and', 'or', 'not', 'in', 'is', 'true', 'false', 'none', 'contains', 'instrument_id', 'time', 'market', 'change_pct'].includes(n)));

export const TYPE_FA = Object.freeze({ number: 'عدد', percent: 'درصد', bool: 'درست/نادرست', text: 'متن' });

export class ColumnError extends Error {
  constructor(rule, message, column = null, code = 'INVALID_INPUT') {
    super(message);
    this.name = 'ColumnError';
    this.rule = rule;
    this.column = column;
    this.code = code;
  }
}

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const toAsciiDigits = (s) => String(s).replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

/* ------------------------------------------------------------------ tokenizer */

const OPS = ['<=', '>=', '==', '!=', '&&', '||', '<', '>', '+', '-', '*', '/', '(', ')', ','];

export function tokenize(src, col = null) {
  const s = toAsciiDigits(src);
  const out = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i += 1; continue; }
    if (ch === '"' || ch === "'") {
      const end = s.indexOf(ch, i + 1);
      if (end < 0) throw new ColumnError('SYNTAX', `${prefix(col)}خطای نحوی (رشته بسته نشده)`, col);
      out.push({ t: 'str', v: s.slice(i + 1, end) });
      i = end + 1;
      continue;
    }
    const num = /^(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+)/i.exec(s.slice(i));
    if (num) { out.push({ t: 'num', v: Number(num[1]), raw: num[1] }); i += num[1].length; continue; }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i));
    if (id) { out.push({ t: 'id', v: id[0].toLowerCase(), raw: id[0] }); i += id[0].length; continue; }
    const op = OPS.find((o) => s.startsWith(o, i));
    if (op) { out.push({ t: 'op', v: op === '&&' ? 'and' : op === '||' ? 'or' : op }); i += op.length; continue; }
    throw new ColumnError('SYNTAX', `${prefix(col)}عبارت غیرمجاز (نویسه «${ch}»)`, col);
  }
  return out;
}

function prefix(col) {
  return col ? `ستون «${col}»: ` : '';
}

/* ------------------------------------------------------------------ parser */

/**
 * expr := or ; or := and ('or' and)* ; and := not ('and' not)* ; not := 'not' not | cmp
 * cmp := sum (cmpop sum)* ; sum := prod (('+'|'-') prod)* ; prod := unary (('*'|'/') unary)*
 * unary := '-' unary | '+' unary | atom ; atom := num | str | id | id '(' args ')' | '(' expr ')'
 */
export function parseExpression(src, col = null) {
  const toks = tokenize(src, col);
  let k = 0;
  const peek = () => toks[k];
  const isOp = (v) => toks[k]?.t === 'op' && toks[k].v === v;
  const isKw = (v) => toks[k]?.t === 'id' && toks[k].v === v;
  const fail = (why) => { throw new ColumnError('SYNTAX', `${prefix(col)}خطای نحوی (${why})`, col); };

  function orExpr() {
    let n = andExpr();
    while (isKw('or') || isOp('or')) { k += 1; n = { type: 'bool', op: 'or', args: [n, andExpr()] }; }
    return n;
  }
  function andExpr() {
    let n = notExpr();
    while (isKw('and') || isOp('and')) { k += 1; n = { type: 'bool', op: 'and', args: [n, notExpr()] }; }
    return n;
  }
  function notExpr() {
    if (isKw('not')) { k += 1; return { type: 'not', arg: notExpr() }; }
    return cmpExpr();
  }
  function cmpExpr() {
    let n = sumExpr();
    while (['<', '<=', '>', '>=', '==', '!='].some(isOp)) { const op = peek().v; k += 1; n = { type: 'cmp', op, args: [n, sumExpr()] }; }
    return n;
  }
  function sumExpr() {
    let n = prodExpr();
    while (isOp('+') || isOp('-')) { const op = peek().v; k += 1; n = { type: 'bin', op, args: [n, prodExpr()] }; }
    return n;
  }
  function prodExpr() {
    let n = unary();
    while (isOp('*') || isOp('/')) { const op = peek().v; k += 1; n = { type: 'bin', op, args: [n, unary()] }; }
    return n;
  }
  function unary() {
    if (isOp('-') || isOp('+')) { const op = peek().v; k += 1; return { type: 'neg', op, arg: unary() }; }
    return atom();
  }
  function atom() {
    const tok = peek();
    if (!tok) fail('عبارت ناتمام');
    k += 1;
    if (tok.t === 'num') return { type: 'num', value: tok.v, int: /^\d+$/.test(tok.raw) };
    if (tok.t === 'str') return { type: 'str', value: tok.v };
    if (tok.t === 'op' && tok.v === '(') {
      const n = orExpr();
      if (!isOp(')')) fail('پرانتز بسته نشده');
      k += 1;
      return n;
    }
    if (tok.t === 'id') {
      if (['and', 'or', 'not'].includes(tok.v)) fail(`«${tok.v}» نابه‌جا`);
      if (isOp('(')) {
        k += 1;
        const args = [];
        if (!isOp(')')) {
          args.push(orExpr());
          while (isOp(',')) { k += 1; args.push(orExpr()); }
        }
        if (!isOp(')')) fail('پرانتز تابع بسته نشده');
        k += 1;
        return { type: 'call', name: tok.v, args };
      }
      return { type: 'name', name: tok.v };
    }
    return fail(`«${tok.v}» نابه‌جا`);
  }

  if (!toks.length) throw new ColumnError('EXPR_EMPTY', `${prefix(col)}عبارت خالی است`, col);
  const tree = orExpr();
  if (k < toks.length) fail(`«${toks[k].v}» اضافه`);
  return tree;
}

function walk(node, fn) {
  fn(node);
  for (const c of node.args ?? []) walk(c, fn);
  if (node.arg) walk(node.arg, fn);
}

function countNodes(node) {
  let n = 0;
  walk(node, () => { n += 1; });
  return n;
}

/* ------------------------------------------------------------------ validation */

function kindOf(node, col) {
  switch (node.type) {
    case 'cmp': case 'bool': case 'not': return 'bool';
    case 'neg': {
      if (kindOf(node.arg, col) === 'text') throw new ColumnError('TYPE_MISMATCH', `${prefix(col)}علامت منفی روی متن مجاز نیست`, col);
      return 'number';
    }
    case 'bin': {
      if (node.args.some((a) => kindOf(a, col) === 'text')) throw new ColumnError('TYPE_MISMATCH', `${prefix(col)}عملیات حسابی روی فیلد متنی مجاز نیست`, col);
      return 'number';
    }
    case 'call': return node.name === 'contains' ? 'bool' : 'number';
    case 'name': return COLUMN_CATALOG.text_fields.includes(node.name) ? 'text' : COLUMN_CATALOG.bool_fields.includes(node.name) ? 'bool' : 'number';
    case 'str': return 'text';
    default: return 'number';
  }
}

/** Validate one column expression; returns {calls, fields, kind}. Throws ColumnError. */
export function validateColumnExpr(name, expr) {
  if (expr.length > COLUMN_CATALOG.max_expr_len) {
    throw new ColumnError('EXPR_TOO_LONG', `ستون «${name}»: طول عبارت ${expr.length} نویسه است؛ حداکثر ${COLUMN_CATALOG.max_expr_len} نویسه مجاز است`, name);
  }
  const tree = parseExpression(expr, name);
  if (countNodes(tree) > 60) throw new ColumnError('EXPR_TOO_COMPLEX', `ستون «${name}»: عبارت بیش از حد پیچیده است`, name);
  const calls = new Set();
  const fields = new Set();
  walk(tree, (n) => {
    if (n.type === 'name') {
      if (n.name in COLUMN_CATALOG.functions || n.name === 'contains') {
        throw new ColumnError('ARITY', `ستون «${name}»: تابع ${n.name} باید با پرانتز و دوره فراخوانی شود، مثل ${n.name}(14)`, name);
      }
      if (!COLUMN_CATALOG.fields.includes(n.name)) {
        if (GATED_FIELDS.has(n.name)) throw new ColumnError('INPUT_UNAVAILABLE', `ستون «${name}»: فیلد «${n.name}» به داده ارائه‌دهنده مجاز نیاز دارد (Owner-gated)`, name, 'INPUT_UNAVAILABLE');
        throw new ColumnError('UNKNOWN_FIELD', `ستون «${name}»: فیلد ناشناخته «${n.name.slice(0, 40)}» (ستون‌ها نمی‌توانند به ستون دیگر ارجاع دهند)`, name);
      }
      fields.add(n.name);
    } else if (n.type === 'call') {
      if (n.name === 'contains') {
        const [a, b] = n.args;
        if (n.args.length !== 2 || a.type !== 'name' || !COLUMN_CATALOG.text_fields.includes(a.name) || b.type !== 'str') {
          throw new ColumnError('ARITY', `ستون «${name}»: contains(فیلد متنی، 'متن') دقیقاً دو آرگومان می‌گیرد`, name);
        }
        return;
      }
      const spec = COLUMN_CATALOG.functions[n.name];
      if (!spec) throw new ColumnError('UNKNOWN_FUNCTION', `ستون «${name}»: تابع ناشناخته «${n.name.slice(0, 40)}»؛ توابع مجاز: ${Object.keys(COLUMN_CATALOG.functions).sort().join(', ')}`, name);
      if (n.args.length !== 1) throw new ColumnError('ARITY', `ستون «${name}»: تابع ${n.name} دقیقاً یک آرگومان (دوره) می‌گیرد؛ ${n.args.length} داده شد`, name);
      const a = n.args[0];
      if (a.type !== 'num' || !a.int) throw new ColumnError('PARAM_TYPE', `ستون «${name}»: دوره ${n.name} باید عدد صحیح ثابت باشد`, name);
      if (a.value < spec.min || a.value > spec.max) {
        throw new ColumnError('PARAM_RANGE', `ستون «${name}»: دوره ${n.name}(${a.value}) خارج از محدوده مجاز ${spec.min} تا ${spec.max} است`, name, 'PARAM_OUT_OF_BOUNDS');
      }
      calls.add(`${n.name}(${a.value})`);
    }
  });
  return { calls: [...calls].sort(), fields: [...fields].sort(), kind: kindOf(tree, name) };
}

const KIND_FA = Object.freeze({ number: 'عددی', bool: 'بولی (درست/نادرست)', text: 'متنی' });

/**
 * Validate and normalize a list of column definitions. Returns the normalized
 * list (name, label, expr, type, decimals, sort). Throws ColumnError.
 */
export function validateColumns(columns) {
  const list = Array.isArray(columns) ? columns : [];
  if (list.length > COLUMN_CATALOG.max_columns) {
    throw new ColumnError('TOO_MANY_COLUMNS', `حداکثر ${COLUMN_CATALOG.max_columns} ستون سفارشی مجاز است؛ ${list.length} ستون داده شد`);
  }
  const re = new RegExp(COLUMN_CATALOG.name_pattern);
  const reserved = new Set(COLUMN_CATALOG.reserved);
  const seen = new Set();
  let sorted = 0;
  return list.map((c, i) => {
    if (!c || typeof c !== 'object') throw new ColumnError('SHAPE', `ستون ${i + 1}: تعریف ستون باید شیء باشد`);
    const name = String(c.name ?? '').trim();
    if (!re.test(name)) throw new ColumnError('NAME_INVALID', `نام ستون «${name.slice(0, 30)}» نامعتبر است: با حرف کوچک لاتین شروع شود، فقط a-z، 0-9 و _ و ۲ تا ۲۴ نویسه`, name || null);
    if (reserved.has(name)) throw new ColumnError('NAME_COLLISION', `نام ستون «${name}» با فیلد/تابع/کلمه رزرو DSL تداخل دارد`, name);
    if (seen.has(name)) throw new ColumnError('NAME_COLLISION', `نام ستون «${name}» تکراری است`, name);
    seen.add(name);
    const type = c.type || 'number';
    if (!COLUMN_CATALOG.types.includes(type)) throw new ColumnError('TYPE_INVALID', `ستون «${name}»: نوع «${String(type).slice(0, 20)}» مجاز نیست؛ یکی از number، percent، bool، text`, name);
    const decimals = c.decimals === undefined || c.decimals === null || c.decimals === '' ? 2 : Number(c.decimals);
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > COLUMN_CATALOG.max_decimals || typeof c.decimals === 'boolean') {
      throw new ColumnError('DECIMALS_RANGE', `ستون «${name}»: تعداد اعشار باید عدد صحیح ۰ تا ${COLUMN_CATALOG.max_decimals} باشد`, name);
    }
    const label = c.label === undefined || c.label === null || c.label === '' ? null : c.label;
    if (label !== null && (typeof label !== 'string' || label.length > COLUMN_CATALOG.max_label_len)) {
      throw new ColumnError('LABEL_INVALID', `ستون «${name}»: برچسب حداکثر ${COLUMN_CATALOG.max_label_len} نویسه متن است`, name);
    }
    const sort = c.sort ?? null;
    if (sort !== null && sort !== 'asc' && sort !== 'desc') throw new ColumnError('SORT_INVALID', `ستون «${name}»: مرتب‌سازی باید asc یا desc باشد`, name);
    if (sort && ++sorted > 1) throw new ColumnError('SORT_INVALID', 'فقط یک ستون می‌تواند مرتب‌سازی پیش‌فرض داشته باشد', name);
    const expr = typeof c.expr === 'string' ? c.expr.trim() : '';
    if (!expr) throw new ColumnError('EXPR_EMPTY', `ستون «${name}»: عبارت خالی است`, name);
    const { kind } = validateColumnExpr(name, expr);
    const want = type === 'percent' ? 'number' : type;
    if (kind !== want) {
      throw new ColumnError('TYPE_MISMATCH', `ستون «${name}»: نوع «${type}» با عبارت ${KIND_FA[kind]} سازگار نیست (عبارت باید ${KIND_FA[want]} باشد)`, name);
    }
    return { name, label, expr, type, decimals, sort };
  });
}

/* ------------------------------------------------------------------ filter ↔ column */

/** Names of custom columns a filter expression references (identifiers not called as functions, outside strings). */
export function columnRefs(expression, columns) {
  if (!expression || !columns?.length) return [];
  const names = new Set(columns.map((c) => c.name));
  let toks;
  try { toks = tokenize(expression); } catch { return []; }
  const refs = new Set();
  toks.forEach((t, i) => {
    if (t.t === 'id' && names.has(t.raw) && !(toks[i + 1]?.t === 'op' && toks[i + 1].v === '(')) refs.add(t.raw);
  });
  return [...refs].sort();
}

/**
 * Remove a column. Refused (ColumnError COLUMN_REFERENCED) when the filter
 * references it, unless `cascade` — then the filter expression is cleared and the
 * result says so. A sort on the removed column falls back to none (reported).
 */
export function removeColumn(config, name, { cascade = false } = {}) {
  const cfg = normalizeConfig(config);
  if (!cfg.columns.some((c) => c.name === name)) throw new ColumnError('NOT_FOUND', `ستون «${name}» وجود ندارد`, name);
  const referenced = columnRefs(cfg.expression, cfg.columns).includes(name);
  if (referenced && !cascade) {
    throw new ColumnError('COLUMN_REFERENCED', `ستون «${name}» در عبارت غربال استفاده شده است؛ ابتدا عبارت را ویرایش کنید یا «حذف و پاک‌کردن عبارت» را بزنید`, name);
  }
  const effects = [];
  const next = { ...cfg, columns: cfg.columns.filter((c) => c.name !== name) };
  if (referenced) { next.expression = ''; effects.push('expression-cleared'); }
  if (cfg.sort.by === name) { next.sort = { by: null, descending: true }; effects.push('sort-reset'); }
  return { config: next, effects };
}

/** Add a column after validating it against the existing ones. */
export function addColumn(config, column) {
  const cfg = normalizeConfig(config);
  const columns = validateColumns([...cfg.columns, column]);
  return { ...cfg, columns };
}

/* ------------------------------------------------------------------ config */

export function defaultConfig() {
  return { version: SCREENER_CONFIG_VERSION, columns: [], expression: '', sort: { by: null, descending: true } };
}

/** Validate a stored/imported config. Throws ColumnError on an invalid one (never half-applies). */
export function normalizeConfig(raw) {
  if (raw === null || raw === undefined) return defaultConfig();
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new ColumnError('SHAPE', 'پیکربندی غربالگر باید شیء باشد');
  if (raw.version !== undefined && raw.version !== SCREENER_CONFIG_VERSION) throw new ColumnError('VERSION', `نسخه پیکربندی غربالگر پشتیبانی نمی‌شود: ${String(raw.version).slice(0, 10)}`);
  const columns = validateColumns(raw.columns ?? []);
  const expression = typeof raw.expression === 'string' ? raw.expression.slice(0, 1000) : '';
  const by = raw.sort?.by ?? null;
  const base = ['close', 'change_pct', 'symbol'];
  if (by !== null && !base.includes(by) && !columns.some((c) => c.name === by)) throw new ColumnError('SORT_UNKNOWN', `مرتب‌سازی بر اساس «${String(by).slice(0, 32)}» ممکن نیست: چنین ستونی وجود ندارد`);
  return { version: SCREENER_CONFIG_VERSION, columns, expression, sort: { by, descending: raw.sort?.descending !== false } };
}

/** Request body fragment for POST /v1/screener. */
export function requestColumns(cfg) {
  return cfg.columns.map(({ name, label, expr, type, decimals, sort }) => ({ name, label, expr, type, decimals, ...(sort ? { sort } : {}) }));
}

/** Server display string → Persian digits (fixed decimals already applied by the server). */
export function displayFa(cell) {
  if (!cell || cell.value === null || cell.value === undefined) return '—';
  if (cell.display === 'true') return 'بله';
  if (cell.display === 'false') return 'خیر';
  return String(cell.display).replace(/[0-9]/g, (d) => FA_DIGITS[Number(d)]).replace(/\./g, '٫').replace(/%$/, '٪').replace(/^-/, '−');
}
