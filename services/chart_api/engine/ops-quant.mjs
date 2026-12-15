/**
 * Quantitative operations for the engine worker: series, constructions,
 * indicators and multi-timeframe alignment. Registered into worker.mjs OPS.
 */

export function install(register, core, refusal) {
  const master = new core.InstrumentMaster(core.INSTRUMENT_FIXTURES);

  const nativeGenerated = (tf) => {
    const p = core.parseTimeframe(tf);
    return p.kind === core.TimeframeKind.TIME && (p.unit === 's' || p.unit === 'm' || p.unit === 'h' || (p.unit === 'D' && p.amount === 1));
  };

  register('bars.series', ({ instrument, timeframe = '1D', from, to, seed = 7, startPrice = 1000 }) => {
    const inst = master.resolve(instrument);
    const tf = core.parseTimeframe(timeframe);
    if (tf.kind !== core.TimeframeKind.TIME) {
      throw refusal('INPUT_UNAVAILABLE', `${timeframe} needs tick/trade data; synthetic OHLC bars cannot be turned into ${tf.kind} bars without fabricating trades`);
    }
    if (nativeGenerated(timeframe)) {
      const s = core.priceLimitedSeries(inst, { from, to, timeframe, seed, startPrice });
      return { instrumentId: inst.id, calendarId: inst.sessionCalendarId, timeframeLabel: 'native', baseTimeframe: timeframe, bars: s.bars, generator: s.generator };
    }
    const base = core.priceLimitedSeries(inst, { from, to, timeframe: '1D', seed, startPrice });
    const agg = core.aggregateSessionAware
      ? core.aggregateSessionAware(base.bars, { from: '1D', to: timeframe, calendarId: inst.sessionCalendarId })
      : { bars: core.aggregateToTimeframe(base.bars, timeframe) };
    return { instrumentId: inst.id, calendarId: inst.sessionCalendarId, timeframeLabel: 'resampled', baseTimeframe: '1D', bars: agg.bars, generator: base.generator };
  });

  register('constructions.catalog', () => (core.CONSTRUCTION_CATALOG ? core.CONSTRUCTION_CATALOG : core.SEQUENCE_CONSTRUCTIONS.map((id) => ({ id }))));
  register('constructions.build', ({ id, bars, ticks, params = {} }) => {
    if (core.buildConstruction) return core.buildConstruction(id, { bars, ticks }, params);
    return core.build(id, ticks ?? bars, params);
  });

  register('indicators.catalog', () => (core.INDICATOR_SPECS ? core.INDICATOR_SPECS : core.INDICATOR_CATALOG));
  register('indicators.compute', ({ id, bars, params = {} }) => {
    if (core.computeIndicator) return core.computeIndicator(id, bars, params);
    return { id, outputs: core.compute(id, bars, params) };
  });

  register('timeframes.catalog', () => core.timeframeCatalog());
  register('timeframes.aggregate', ({ bars, from, to, calendarId }) => {
    if (core.aggregateSessionAware) return core.aggregateSessionAware(bars, { from, to, calendarId });
    return { bars: core.aggregateToTimeframe(bars, to), label: 'resampled' };
  });

  register('mtf.align', ({ bars, base, higher, calendarId }) => {
    if (core.mtfAlign) return core.mtfAlign(bars, { base, higher, calendarId });
    return { rows: core.alignmentMatrix(bars, higher) };
  });
}
