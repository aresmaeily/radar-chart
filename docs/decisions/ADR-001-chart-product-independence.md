# ADR-001 — RADAR CHART runs independently of the RADAR BOURSE website

- **Status:** Accepted
- **Date:** 2026-12-09
- **Phase:** 2 (chart core and primary UX)
- **Supersedes:** nothing
- **Source baseline:** `7a41563968dc5ac5d57f5f3d7ac3a674e735ee58` (shekar-saham)
- **Target baseline:** `1f95d7adcc83b49c2ec31191f953f1c9ee2a8054` (radar-chart)

## Context

The charting functionality being migrated was written as part of a website: the
chart API imported `market_service`, the request path ran through website
authentication, and the front end assumed a same-origin deployment next to
`/api/analyze`. The execution order for this product is explicit that the chart
must "operate independently of the RADAR BOURSE website" while reusing the
existing engines wherever they are technically appropriate.

Two failure modes had to be avoided:

1. **A cosmetic split.** Copying the chart code into a second repository but
   leaving it wired to the website's data service. The chart would appear
   independent and fail the moment the website was unavailable.
2. **A rewrite for its own sake.** Re-implementing indicator, backtest and
   strategy logic that already works and is already covered by tests.

## Decision

**1. The chart talks to an adapter, never to a provider.**

Every series entering the product passes through an adapter implementing:

```
listSymbols()                                  -> [{id, name}]
getSeries({symbol, timeframe, limit})           -> {symbol, timeframe, bars, provenance, verified, providerId, note}
sourceKind                                     -> 'fixture' | 'user-import' | 'provider'
```

Three adapters ship today: `FixtureAdapter` (deterministic, seeded),
`CsvImportAdapter` (user-owned files), and the service-side chart API which
returns data from the migrated engines. The renderer has no method that accepts
a URL, a symbol-plus-provider, or a promise it resolves itself.

**2. `market_service` is removed from the chart request path.**

The Python service (`services/chart_api/app.py`) serves chart data for the
migrated engines directly. The website's `market_service` module remains in the
upstream snapshot for provenance and for the website's own tests, but nothing on
the chart path imports it. This is enforced by
`tests/product/test_independence.py` (Python) and
`apps/web/test/independence.test.js` (browser bundle), not by convention.

**3. Trust is assigned once, at the boundary.**

`resolveTrust` is the single rule:

| provenance            | verified | trust                |
|-----------------------|----------|----------------------|
| `USER_IMPORT`         | any      | `USER_IMPORTED`      |
| `VERIFIED_PROVIDER`   | `true`   | `HISTORICAL`         |
| anything else         | any      | `SYNTHETIC_OR_PAPER` |

The browser mirrors this function rather than re-deriving labels, so a component
cannot upgrade a series by displaying it. `labelSeries` returns a frozen
descriptor; the tests assert that mutation throws and that a spread copy cannot
be relabelled through the resolver.

**4. Reuse is by import, not by fork.**

The migrated engines (indicators, backtest, strategy DSL, replay helpers) stay
byte-identical under `upstream/shekar-saham/`, verified by
`scripts/verify_import.py` against the source commit. The new product imports
them. The chart core (`packages/chart-core`) is new code, but it is
new because the website never had a browser-side analysis core — not because
the existing one was replaced.

**5. The product has no build-time dependency on the website.**

`apps/web/build.mjs` produces a static folder that runs from any static host or
from the filesystem. It fails the build if a module still references the
repository layout, if an import target is missing, or if a required element
disappears from `index.html`.

## Consequences

**Positive**

- The chart can be served without the website process, without its database and
  without its scheduler.
- Trust labelling has one implementation and a truth table that both runtimes
  are tested against.
- Reuse is auditable: an import either points into the verified snapshot or it
  is new code with its own tests.

**Negative / accepted costs**

- Fixture data is the default in an unconfigured install. That is intentional:
  an unconfigured chart must not look like live market data, so it is labelled
  `SYNTHETIC_OR_PAPER` and the badge is always visible.
- A real provider adapter is **not** implemented in this phase. The order
  forbids enabling production integrations, so the provider path exists as a
  contract and a labelled seam, not as a live connection.
- The adapter seam adds one indirection on every load. Measured cost is inside
  the chart-core performance budget (`docs/benchmark/RESULTS.md`).

## Verification

| Claim | Test |
|---|---|
| No website module on the chart path (Python) | `tests/product/test_independence.py` |
| No website reference in the browser bundle | `apps/web/test/independence.test.js` |
| Browser trust labels equal service labels | `apps/web/test/independence.test.js`, `tests/product/test_trust_rules.py` |
| Build is self-contained and reference-clean | `apps/web/test/build.test.js` |
| Migrated engines unchanged | `tests/migration/test_import_integrity.py`, `scripts/verify_import.py` |
