// Regenerates docs/data/INDICATORS.md from the live spec table (single source of truth).
// Usage: node scripts/gen_indicators_doc.mjs > docs/data/INDICATORS.md
import { INDICATOR_SPECS, INDICATOR_SPEC_VERSION } from '../packages/chart-core/src/indicators/specs.js';

const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const params = (ps) => ps.map((p) => (p.type === 'enum' ? `${p.name}∈{${p.values.join(',')}}=${p.default}` : `${p.name}:${p.type}=${p.default} [${p.min}..${p.max}]`)).join('; ') || '—';
const outs = (os) => os.map((o) => `${o.name}${o.offset && o.offset !== 0 ? ` (display ${o.offset})` : ''}${o.lookAhead ? ' ⚠look-ahead' : ''}`).join(', ');
const impl = INDICATOR_SPECS.filter((s) => s.status === 'implemented');
const lines = [];
lines.push('# Indicators — declarative catalog (D5)', '');
lines.push(`Generated from \`packages/chart-core/src/indicators/specs.js\` (spec version \`${INDICATOR_SPEC_VERSION}\`) by \`node scripts/gen_indicators_doc.mjs\`. Do not edit by hand.`, '');
lines.push(`- Specs: **${INDICATOR_SPECS.length}** — implemented **${impl.length}**, owner-gated **${INDICATOR_SPECS.length - impl.length}** (\`SUPPLY_DEMAND_HAGHIGHI\`, needs real حقیقی/حقوقی client-type data).`);
lines.push('- Status vocabulary: every implemented indicator is **Implemented + Tested** against an independent Python reference (`tests/reference/indicator_refs.py`, naive loops written from the formula, not from the JS) on 4 fixtures × ≥2 parameter sets (`tests/reference/test_indicators_reference.py`). This is *independent numerical validation*, not a claim of parity with any vendor (TradingView/Faraz) — vendor conventions differ (seeds, smoothing) and are not tested.');
lines.push('- Contracts (all specs): output length = input length; warm-up = `null`; inputs never mutated; value at i depends on bars[0..i] (truncation-tested in `packages/chart-core/test/indicator-specs.test.js`) except outputs explicitly flagged ⚠look-ahead (only `ZIGZAG.zigzag`, a display series; use `ZIGZAG.confirmed` for signals).');
lines.push('- Missing data: non-finite OHLC or non-increasing time → `INVALID_INPUT`; a volume input with missing volume → `INPUT_UNAVAILABLE`. No interpolation or forward fill anywhere.');
lines.push('- Upstream parity (ported with attribution from shekar-saham `indicator_catalog.py` / `indicator_reference.py` / `indicators.py`): OBV, VWAP(`anchor=none`), ADL, NEW_HIGH_RATE — parity-tested against the upstream code. Deviation: warm-up is `null` (upstream 0.0). VWAP adds session/week/month anchoring on the market calendars (IR_TSE Sat–Wed Asia/Tehran; forex day rolls 17:00 New York).');
lines.push('- API: `GET /v1/indicators[?category=]`, `GET /v1/indicators/{id}`, `POST /v1/indicators/{id}` with `{bars | source:{instrument,timeframe,from,to,seed}, params, series?, input_trust}`.', '');
lines.push('| id | name (fa) | category | pane | params (default [min..max]) | warm-up | outputs | repaint | reference |');
lines.push('|---|---|---|---|---|---|---|---|---|');
for (const s of INDICATOR_SPECS) {
  lines.push(`| \`${s.id}\` | ${esc(s.name)} (${esc(s.nameFa)})${s.status !== 'implemented' ? ' **[Owner-gated]**' : ''} | ${s.category} | ${s.pane} | ${esc(params(s.params))} | ${esc(s.warmup.formula)}${s.warmup.barsAtDefaults !== null ? ` (=${s.warmup.barsAtDefaults})` : ''} | ${esc(outs(s.outputs))} | ${esc(s.repaint.split(':')[0])} | ${s.reference ? `\`${s.reference.split('::')[1]}\`` : '—'} |`);
}
lines.push('', '## Formulas and per-indicator declarations', '');
for (const s of INDICATOR_SPECS) {
  lines.push(`### ${s.id} — ${s.name} / ${s.nameFa}`, '');
  lines.push(`- Status: ${s.status === 'implemented' ? 'Implemented + Tested (independent reference)' : 'Owner-gated'}; version ${s.version}; inputs: ${s.inputs.join(', ')}`);
  lines.push(`- Formula: ${s.formula}`);
  lines.push(`- Warm-up: ${s.warmup.formula} (${s.warmup.kind})`);
  lines.push(`- Missing data: ${s.missingData}`);
  lines.push(`- Repaint: ${s.repaint}`);
  lines.push(`- Look-ahead: ${s.lookAhead ? 'declared (see outputs)' : 'none'}; tolerance ${s.tolerance}`);
  if (s.upstream) lines.push(`- Upstream: \`${s.upstream}\``);
  if (s.notes) lines.push(`- Notes: ${s.notes}`);
  lines.push('');
}
process.stdout.write(lines.join('\n'));
