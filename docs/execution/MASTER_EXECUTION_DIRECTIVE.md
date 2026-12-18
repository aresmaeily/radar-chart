# MASTER EXECUTION DIRECTIVE
# RADAR CHART — INDEPENDENT PROFESSIONAL CHARTING, QUANTITATIVE RESEARCH AND AI INTELLIGENCE PLATFORM

**Mission:** Complete RADAR CHART as a genuinely independent, production-grade, multi-platform charting and quantitative intelligence product. Deliver a professional experience that matches the relevant capabilities of Faraz Chart and TradingView, then extend it with evidence-driven quantitative research, governed multi-agent AI, company/fundamental intelligence, research memory, and continuous product intelligence.

**Execution mode:** Continuous, evidence-driven, multi-agent engineering. Do not stop after producing another roadmap, audit, mock-up, or partial implementation. Inspect the actual repositories, implement the executable work, test it, fix defects, document evidence, and continue until all deliverable work is accepted or a genuine owner-controlled blocker remains.

**Primary repositories**

- Independent chart product: `aresmaeily/radar-chart`
- Source product and upstream reference: `aresmaeily/shekar-saham`

**Verified starting references (re-fetch before making changes):**

- `radar-chart` main: `f4728c67943b9cfea92d98c2371ff413d85d9151`
- `shekar-saham` main: `7a41563968dc5ac5d57f5f3d7ac3a674e735ee58`
- `radar-chart` PR #2 was merged on 2026-12-10.
- The chart repository has two successful push CI runs recorded on the current starting SHA: `48503788309` and `48503032767`.

These are audit baselines, not permission to overwrite newer work. Always refresh GitHub state before acting.

---

# PART A — AUTHORITY, PRODUCT IDENTITY AND NON-NEGOTIABLE RULES

## A1. Product identity

RADAR CHART is an independent charting and quantitative research product for:

1. Web.
2. Windows desktop.
3. Android.

It must not be a chart tab, a website-only module, or a WebView pretending to be a native desktop/mobile product.

The chart core, chart state, data contracts, workspace, indicators, replay, strategy execution, backtesting and research artifacts must remain usable without the RADAR BOURSE website.

Optional integration with RADAR BOURSE is allowed only through explicit, versioned, authenticated and documented APIs/adapters. The chart must continue to function when the website is unavailable.

Build a reusable product architecture with platform-specific presentation and packaging, not three unrelated implementations.

## A2. Human authority and governance

The owner is the final authority for consequential decisions.

Follow this control chain:

Human Authority → Thin Governor / Policy Gate → Central Orchestrator / AI Brain → Bounded Specialist Capabilities and Deterministic Services → Evidence / Artifact / Memory / Version → Advisory Result → Human Approval.

The Governor controls authorization, transition policy, run identity, provenance, budgets, quotas and audit integration. It must not duplicate financial calculations or existing lifecycle guards.

The Orchestrator owns task decomposition, specialist selection, bounded delegation, parallelism, synthesis and termination. It does not own financial truth.

## A3. Preserve all existing safety gates

The following must remain disabled unless the owner explicitly authorizes a change through the applicable decision process:

- `AI2_ENABLED=0`
- `SCHEDULER_ENABLED=0`
- `LIVE_MARKET_DATA_ENABLED=0`
- `BROKER_ORDERS_ENABLED=0`
- `EXTERNAL_NOTIFICATIONS_ENABLED=0`
- `LLM_PROVIDER_ENABLED=0`

Do not enable these gates to make a demo look complete.

Do not activate live providers, broker connections, external notification channels, LLM providers or real-data AI-2 execution without the required owner authorization and acceptance evidence.

`verified=False` must never produce a verified/live trust label. Preserve the established distinctions for synthetic/paper data, user-imported series and verified historical-provider data.

Synthetic data is not live data. A specification is not runtime proof. A UI mock is not a working feature.

## A4. Prohibited actions

No autonomous trading, broker orders, production mutation, automatic release, automatic promotion, permission escalation, budget self-modification, self-spawning agent hierarchy or self-modifying production logic.

Do not bypass G2.

Do not weaken tests, delete upstream assertions, silently skip failing tests, falsify provenance, manufacture benchmark results or change a capability status without matching evidence.

Never expose secrets, tokens, private keys, credentials or sensitive account data.

No force-push, shared-history rewrite, destructive reset, branch deletion, unapproved repository settings change, branch-protection change, merge, deployment or publication.

Preserve existing PRs and owner decisions. Do not create another repository. Continue on the existing `aresmaeily/radar-chart` repository.

## A5. Engineering decision rule

Prefer reuse over rewrite.

The existing chart repository already contains a migrated source snapshot, a separate chart API, chart-core modules, web application, tests and benchmark records. Inspect them before changing architecture.

The upstream snapshot under `upstream/shekar-saham/` is provenance-preserving imported source. Do not casually modify it. Implement product-owned improvements in the independent product layers. If an upstream correction is necessary, document the source correction, import impact, provenance and owner approval requirements.

A rewrite is permitted only after a written technical comparison proves additive hardening cannot meet the requirement.

---

# PART B — MANDATORY INITIAL FORENSIC REVIEW

Before implementation, perform a complete, reproducible baseline audit.

## B1. Inspect both repositories

Read the complete relevant source, not only README files.

For `radar-chart`, inspect:

- All branches, tags, commits, PRs, issues, CI workflows and current Git status.
- Root README, license, NOTICE and dependency manifests.
- `upstream/IMPORT_MANIFEST.json` and import verification tooling.
- `upstream/shekar-saham/` chart-related source and its provenance.
- `services/chart_api/`
- `packages/chart-core/`
- `apps/web/`
- `tests/`
- `scripts/`
- `docs/migration/`
- `docs/benchmark/`
- All platform scaffolds and packaging configurations.
- Every workflow, governance scanner, security rule and test configuration.

Inspect the full directory tree and identify actual files. Do not assume a file exists merely because an old report mentions it.

For `shekar-saham`, inspect:

- Current `main` and relevant historical commits.
- `docs/active/WS10_CHART_PRO_DIRECTIVE_2026-11-02.md`
- `docs/active/MASTER_RADAR_INDICATOR_AND_ANALYST_2026-11-04.md`
- `docs/active/MASTER_RADAR_DSL_AND_AI_STUDIO_2026-11-04.md`
- `docs/active/MASTER_RADAR_BACKTEST_FORWARD_SPECS_2026-11-04.md`
- `docs/active/MASTER_RADAR_CAPABILITY_MATRIX_2026-11-04.md`
- `docs/STATUS.md`
- `docs/CHANGELOG.md`
- `README.md` and `README.fa.md`
- Chart API, chart builders, derived chart engines, indicators, indicator catalog, indicator manager, strategy DSL, backtest, forward test, analyst and research modules.
- Electron and Android-related files.
- AI governance, Research Loop, AI-MA, memory, source intelligence and product-loop implementation.
- Tests that exercise these capabilities.

Search for every chart-related module, API route, UI component, data model, indicator, strategy engine, test and decision record in both repositories.

Produce a source-to-product traceability inventory. For every relevant upstream capability, record:
- Original path and source commit.
- Imported path and checksum/provenance.
- Independent product implementation path.
- API contract.
- UI surface.
- Test files.
- Current evidence and gaps.
- Whether reuse, adapter, refactor or new implementation is justified.

## B2. Reconcile repository truth

The existing chart repository documentation contains stale handoff information.

In particular:

- GitHub confirms PR #2 has merged. Do not repeat the old claim that it is still an unmerged fork PR.
- The root README describes Phase 2 as the next phase, while the handoff records Phase 3 work.
- `STATUS.md` and `HANDOFF.md` use inconsistent checkpoint labels.
- The owner-provided original 24-dimension matrix exists in the project records. Do not claim that it is unavailable.
- The original matrix and the repository's internal D01–D24 mapping are not automatically equivalent.

Correct these documents using actual GitHub state and executable evidence. Preserve historical information in a clearly labelled history section. Never erase historical records merely to make documentation appear consistent.

## B3. Baseline report

Create a versioned baseline report containing:

1. Exact HEAD SHA for each repository.
2. Branch and PR state.
3. Current CI results and exact run IDs.
4. Clean/dirty working-tree state.
5. Imported-file integrity and source provenance.
6. Test inventory and results.
7. Product architecture and dependency map.
8. Capability status matrix.
9. Security and governance status.
10. Platform build status.
11. Known defects and technical debt.
12. Owner-gated decisions.
13. Implementation sequence and acceptance criteria.

Do not calculate a global completion percentage without an owner-approved weighting model.

---

# PART C — SIX-AGENT EXECUTION ORGANIZATION

Use one Central Orchestrator and five bounded specialist workstreams. If the installed coding environment supports independent agents, use them. Otherwise expose the specialists as bounded agent-as-tool capabilities.

Do not assume a specific framework. Discover the actual installed agent runtime, available skills, MCP tools, lifecycle hooks, task delegation and artifact facilities before configuring them.

## AGENT 1 — CENTRAL ORCHESTRATOR / PROJECT GOVERNOR

**Mission:** Own the execution system and deliver the complete product through controlled delegation.

Responsibilities:

- Maintain the master task registry and dependency graph.
- Assign every task an ID, owner, priority, dependencies, acceptance test and evidence requirement.
- Divide work into independent, non-overlapping file ownership boundaries.
- Run independent workstreams in parallel where safe.
- Resolve integration conflicts.
- Maintain the canonical RunContext and RunProvenance.
- Enforce governance gates, budgets, timeouts, retries and kill switches.
- Track all blockers and owner decisions.
- Require evidence from every specialist.
- Prevent duplicate work and conflicting edits.
- Integrate completed branches incrementally.
- Ensure the documentation reflects the exact current code and CI state.
- Keep working on independent tasks when another task is blocked.

Required outputs:

- `docs/execution/MASTER_TASK_REGISTER.md`
- `docs/execution/DEPENDENCY_GRAPH.md`
- `docs/execution/AGENT_ASSIGNMENTS.md`
- `docs/execution/OWNER_DECISIONS_REQUIRED.md`
- `docs/execution/EXECUTION_LOG.md`
- `docs/execution/ACCEPTANCE_DASHBOARD.md`

The Orchestrator may not approve its own owner-gated changes.

## AGENT 2 — REPOSITORY FORENSICS, ARCHITECTURE AND COMPETITIVE BENCHMARK AUDITOR

**Mission:** Establish repository truth and independently prove product capability parity.

Responsibilities:

- Audit both repositories and imported source.
- Map every upstream chart capability to the independent product.
- Review the 24 original owner-defined benchmark dimensions.
- Reconcile original matrix numbering with internal D01–D24 identifiers.
- Review Faraz Chart and TradingView using current, lawful, public evidence.
- Record source URLs, access dates, exact claims, product tiers and limitations.
- Identify feature parity gaps and meaningful opportunities for differentiation.
- Review all architectural decisions and integration boundaries.
- Independently challenge completion claims from the engineering agents.
- Maintain a capability matrix with evidence links and exact tested SHAs.
- Identify stale, contradictory or misleading documentation.

Required outputs:

- `docs/architecture/REPOSITORY_FORENSICS.md`
- `docs/architecture/UPSTREAM_TRACEABILITY.md`
- `docs/benchmark/OWNER_MATRIX_MAPPING.md`
- `docs/benchmark/COMPETITIVE.md`
- `docs/benchmark/GAP_ANALYSIS.md`
- `docs/benchmark/ACCEPTANCE_EVIDENCE_INDEX.md`

Agent 2 must not mark a feature complete solely because the implementation agent says it is complete.

## AGENT 3 — CHART CORE, RENDERING AND PRODUCT UX ENGINEER

**Mission:** Deliver a professional, responsive and reliable charting experience.

Responsibilities:

- Chart-core architecture and mathematical correctness.
- Rendering, canvas/SVG behavior and browser integration.
- Chart interaction, scaling, pan, zoom, crosshair and axes.
- Standard and derived chart types.
- Drawings, annotations and drawing persistence.
- Multi-chart layouts and synchronization.
- Workspace save/load/import/export.
- Replay UI and synchronized replay.
- Indicator visualization and multi-pane behavior.
- Web product UI and shared desktop/mobile presentation.
- Accessibility, keyboard navigation, responsiveness and Persian RTL.
- Windows and Android presentation integration in coordination with Agent 6.

All features must be implemented through product interfaces and tested through real interactions, not source-string assertions.

Required outputs:

- Working chart UI and chart-core implementation.
- Versioned component and interaction contracts.
- Browser-level E2E tests.
- Rendering evidence.
- Updated product documentation.

## AGENT 4 — DATA, MARKET, API AND QUANTITATIVE ENGINEER

**Mission:** Deliver trustworthy data and deterministic quantitative capabilities.

Responsibilities:

- Independent chart API and API versioning.
- Market data contracts and source adapters.
- Instrument master and symbol identity.
- Timeframes, market calendars and session semantics.
- Iranian market and Jalali-calendar support.
- Forex and other supported market metadata.
- Historical-data provenance and point-in-time correctness.
- Trust labels and data quality.
- Corporate actions and adjustment semantics.
- Indicators and independent reference calculations.
- MTF aggregation and no-look-ahead behavior.
- Strategy execution adapters.
- Backtest and shared execution model.
- Walk-forward and out-of-sample evaluation.
- Robustness, statistical validity and risk analytics.
- Import/export and reproducibility envelopes.

Keep all calculations deterministic and testable. AI must not replace financial calculations or data validation.

Required outputs:

- Versioned data/API contracts.
- Deterministic engines and reference tests.
- Data provenance and trust reports.
- Backtest/WFO acceptance reports.
- Independent numerical validation evidence.

## AGENT 5 — AI BRAIN, MULTI-AGENT RESEARCH AND INTELLIGENCE ENGINEER

**Mission:** Make RADAR CHART an intelligent research and analysis platform, not merely a chart renderer.

Implement the chart-product integration with the RADAR BOURSE AI roadmap.

Responsibilities:

- AI-1 Central Brain foundation.
- AI-2 governed Research Loop integration.
- AI-MA multi-agent runtime and specialist registry.
- AI-3 episodic and semantic research memory.
- AI-4 governed indicator, filter and strategy generation.
- AI-5 proactive intelligence design and gated execution.
- AI-6 external and company intelligence.
- AI-7 continuous learning and product intelligence.
- Evidence-grounded chart analysis.
- Market regime interpretation.
- Strategy and indicator explanation.
- Fundamental and company dossier integration.
- Prediction registration and outcome feedback.
- Research hypotheses, challenge and synthesis.
- Prompt, model and evaluation versioning.
- Explainability and uncertainty presentation.

Build logical capabilities first. Admit a separate runtime agent only when it has a distinct capability, contract, authority boundary, allowed tools, measurable benefit and acceptable coordination cost.

Required outputs:

- `docs/ai/AI_BRAIN_ARCHITECTURE.md`
- `docs/ai/AI_CAPABILITY_MATRIX.md`
- `docs/ai/AI_GOVERNANCE_AND_GATES.md`
- `docs/ai/RESEARCH_LOOP_INTEGRATION.md`
- `docs/ai/AI_ACCEPTANCE_EVIDENCE.md`

## AGENT 6 — INDEPENDENT QA, SECURITY, RELIABILITY AND RELEASE AUDITOR

**Mission:** Independently prove that the product is usable, safe, reliable and releasable.

Responsibilities:

- Independent code and architecture review.
- Unit, integration, API, browser E2E and regression testing.
- Numerical and deterministic reproduction.
- Real browser rendering verification.
- Performance profiling and reproducible benchmarking.
- Security review and threat modelling.
- Prompt-injection and untrusted-content tests.
- API authentication and authorization review.
- Storage, workspace and import/export safety.
- Cross-platform validation.
- Windows installer, upgrade and rollback verification.
- Android build and device-level verification.
- Crash recovery and offline behavior.
- Accessibility and Persian UI validation.
- CI and release artifact verification.
- Failure-path and kill-switch testing.

Agent 6 must remain independent from the implementation agents. It must not simply reuse their assertions as proof.

Required outputs:

- `docs/qa/TEST_STRATEGY.md`
- `docs/security/THREAT_MODEL.md`
- `docs/qa/INDEPENDENT_ACCEPTANCE_REPORT.md`
- `docs/release/PLATFORM_ACCEPTANCE.md`
- `docs/benchmark/PERFORMANCE_RESULTS.md`

---

# PART D — THE 24 OWNER-DEFINED PRODUCT DIMENSIONS

The owner-provided original matrix contains 24 dimensions. Preserve its wording and intended scope. Do not silently remap or omit requirements.

Create a traceability table mapping each original dimension to the current repository's D identifiers, source files, product modules, tests, CI workflow and acceptance evidence.

The 24 dimensions are:

1. **Chart Types**
2. **Timeframes**
3. **Multi-Chart Layouts**
4. **Drawing Tools**
5. **Indicators**
6. **Custom Indicators / Scripting**
7. **Bar Replay**
8. **Alerts and Monitoring**
9. **Watchlists and Screener**
10. **Multi-Timeframe Analysis**
11. **Strategy Scripting Language**
12. **Backtesting**
13. **Walk-Forward and Out-of-Sample Evaluation**
14. **Robustness and Risk Analytics**
15. **AI Chart Analysis**
16. **AI Strategy Designer**
17. **AI Research Loop and Research Memory**
18. **Mobile Usability (Android)**
19. **Desktop Usability (Windows)**
20. **Performance**
21. **Security**
22. **Persian and Iran-Market Support**
23. **Reliability and Data Integrity**
24. **Import, Export and Research Artifacts**

## D1. Chart types

Deliver and validate:

- Candlesticks.
- Hollow candles.
- Volume candles.
- OHLC bars.
- Line and area.
- Heikin-Ashi.
- Renko.
- Kagi.
- Point & Figure.
- Line Break.
- Range bars, including the original 10R, 100R and 1000R constructions.
- Volume bars.
- Tick bars.
- Second-based constructions and other documented original chart requirements.

Preserve exact construction semantics. Do not approximate one construction by merely changing its rendering style.

Derived constructions must declare their input requirements, deterministic rules, warm-up and reconstruction/backward-stepping capabilities.

## D2. Timeframes

Support standard, custom, second-based and tick-based intervals where the data contract supports them.

Preserve:

- Correct aggregation.
- Session-aware timestamps.
- Market calendars.
- Timezone semantics.
- Jalali display and date navigation.
- Native versus resampled labeling.
- Historical navigation.
- No-look-ahead rules.

Never silently convert unavailable lower-timeframe data into invented data.

## D3. Multi-chart workspace

Build beyond the initial 1/2/4 layouts where the architecture and performance tests support it.

Include:

- Multiple chart panes.
- Configurable layouts.
- Synchronized crosshair and time.
- Symbol linking.
- Timeframe linking.
- Indicator and drawing policy.
- Workspace persistence.
- Detachable chart windows.
- Multi-monitor behavior.
- Synchronized replay.
- Recovery after application restart.

Test real window behavior, not only a simulated state machine.

## D4. Drawing tools

Deliver a professional drawing system with:

- Trendlines.
- Horizontal and vertical lines.
- Rays and extended lines.
- Channels.
- Fibonacci retracement and extension.
- Shapes and annotations.
- Text notes.
- Selection, editing, deletion, locking and grouping.
- Coordinate stability during zoom, pan, resize and timeframe changes.
- Persistent storage and export/import.
- Multi-chart drawing behavior.

Provide keyboard shortcuts, contextual controls and undo/redo where appropriate.

## D5. Indicators

Preserve the existing indicator catalog and improve it through independent reference calculations.

At minimum, cover the existing documented catalog and expand it systematically:

- Trend.
- Momentum.
- Volatility.
- Volume.
- Breadth.
- Market structure.

Each indicator must define:

- Mathematical formula.
- Parameter schema and bounds.
- Warm-up semantics.
- Missing-data behavior.
- Repaint behavior.
- Look-ahead declaration.
- Required inputs.
- Output series.
- Independent reference implementation where applicable.
- Numerical tolerance and test fixtures.

Do not claim an indicator is independently validated when its reference implementation is the same implementation under test.

## D6. Custom indicators and scripting

Keep the two existing concepts separate:

1. Declarative JSON indicator packages.
2. RADAR Strategy Language (RSL) strategy programs.

Do not merge them into an unrestricted code execution system.

Improve the safe indicator package lifecycle, schema validation, versioning, checksum, install/upgrade/disable/remove and export/import.

Improve RSL-1.0.0 with:

- Clear language specification.
- Lexer/parser/type checker.
- AST validation.
- Resource budgets.
- Function whitelist.
- No-look-ahead enforcement.
- Deterministic runtime.
- Versioning and migration policy.
- Syntax diagnostics.
- Editor integration.
- Examples and documentation.

Do not claim Pine Script compatibility unless a separate, legally and technically valid compatibility suite proves it.

## D7. Bar Replay

Deliver:

- Play/pause.
- Seek.
- Step forward/backward.
- Speed control.
- Event and audit records.
- Deterministic replay.
- Timeframe-aware stepping.
- Multi-chart synchronization.
- Drawing and indicator behavior during replay.
- Replay state persistence where appropriate.

For non-backtrackable constructions, refuse backward stepping with a clear typed reason. Never silently approximate a reconstruction.

## D8. Alerts and monitoring

Deliver a governed alert engine for:

- Price levels.
- Indicator conditions.
- RSL conditions.
- Multi-timeframe conditions.
- Volume and volatility events.
- Watchlist changes.
- Company disclosures where admitted.
- Data staleness and source failures.
- Research-result maturity.

Include deduplication, idempotency, audit trail, expiry, invalidation, delivery state and user-controlled preferences.

Keep external notifications disabled until explicitly authorized.

## D9. Watchlists and screener

Deliver:

- Multiple watchlists.
- Search and filtering.
- Custom columns.
- Sorting and saved views.
- Multi-market instrument metadata.
- Filter composition.
- Strategy and indicator conditions.
- Historical screening where point-in-time data is available.
- Explainable results and evidence.
- Exportable result sets.

Do not confuse a current-universe screen with a historically valid point-in-time screen.

## D10. Multi-timeframe analysis

Implement deterministic alignment and resampling.

Enforce:

- Correct bucket closure.
- No future-bar leakage.
- Base-timeframe validation.
- Explicit missing-period behavior.
- Timezone and calendar correctness.
- MTF signal provenance.
- Typed refusal when an invalid transformation is requested.

## D11. Strategy scripting language

Improve RSL as a safe strategy language, including editor UX, validation, syntax highlighting, typed diagnostics, templates, versioning and strategy testing.

Preserve strict sandboxing, resource budgets, deterministic behavior and no-look-ahead.

## D12. Backtesting

Deliver professional deterministic backtesting with:

- Single and multi-symbol strategies.
- Portfolio simulation.
- Explicit execution assumptions.
- Costs, commission, spread and slippage.
- Latency.
- Liquidity and volume constraints.
- Lot sizes and market-specific constraints.
- Same-bar policy.
- Pessimistic intrabar handling where appropriate.
- Benchmark comparison.
- Trade ledger.
- Equity and drawdown curves.
- Risk and performance metrics.
- Reproducibility digest.
- Clear refusal and limitation records.

All assumptions must be visible and recorded. The execution model must be shared by compatible backtest and forward-test paths.

## D13. Walk-forward and out-of-sample evaluation

Deliver:

- Anchored and rolling windows.
- Disjoint train/test periods.
- Holdout isolation.
- One-time OOS confirmation after in-sample selection.
- WFO efficiency.
- Window-level metrics.
- Regime-sliced performance.
- Leakage protection.
- Reproducible run metadata.
- Exportable reports.

OOS results must not influence the in-sample selection process.

## D14. Robustness and risk analytics

Deliver:

- Drawdown and recovery.
- Exposure.
- Tail risk.
- Risk-adjusted metrics.
- Trade distribution.
- Sensitivity analysis.
- Parameter stability.
- Monte Carlo where statistically justified.
- Regime robustness.
- Liquidity and capacity constraints.
- Multiple-testing controls.
- Benchmark and baseline comparisons.
- Uncertainty and limitations.

Do not manufacture confidence or statistical significance.

## D15. AI Chart Analysis

Build an evidence-grounded analysis experience that can:

- Explain current chart structure.
- Interpret trend, momentum, volatility and volume.
- Compare timeframes.
- Identify relevant support/resistance evidence.
- Explain indicator interactions.
- Identify conflicts and uncertainty.
- Explain scenario conditions and invalidation.
- Summarize market regime.
- Link every claim to evidence and its data cutoff.

Separate observed facts, calculated metrics, model interpretations, scenarios and recommendations.

Never invent price levels, fundamentals, citations or guarantees.

## D16. AI Strategy Designer

Target a governed workflow:

Natural-language request → ambiguity clarification → structured hypothesis → RSL or supported strategy specification → validation → sandbox → deterministic backtest → WFO/OOS → robustness and risk evaluation → comparison → human review.

Do not execute generated code using `eval`, `exec` or unrestricted runtime facilities.

Generated strategies remain candidates until all required lifecycle and approval gates are satisfied.

## D17. AI Research Loop and Research Memory

Integrate the existing bounded research lifecycle:

Question → Hypothesis → Candidate → Deterministic Evaluation → Comparison → Learning → Next Hypothesis.

Required capabilities:

- Immutable run identity.
- Dataset and code version.
- Prompt/model/evaluation/policy versions.
- Provenance.
- Budget/time/iteration limits.
- Duplicate detection.
- Evidence artifacts.
- Failure recovery.
- Invalidation.
- Human approval state.
- Independent reproduction for consequential findings.

Separate memory:

- Run Context: current execution state.
- Episodic Memory: immutable research evidence.
- Semantic Memory: curated, versioned knowledge.

No memory operation may silently modify production behavior.

## D18. Android

Deliver a genuinely usable Android application.

Required:

- Proper Android build.
- Device-level testing.
- Responsive chart interaction.
- Touch gestures.
- Drawing interaction.
- Navigation.
- Watchlists.
- Replay controls.
- Workspace behavior.
- Local storage and recovery.
- Offline/error behavior.
- RTL Persian UX.
- Performance and memory testing.
- Versioned installable artifact.
- Reproducible build and provenance.

A README, PWA manifest or Capacitor scaffold is not proof of an Android application.

## D19. Windows

Deliver a real Windows desktop application.

Required:

- Electron shell or justified native packaging architecture.
- Proper window management.
- Multi-monitor behavior.
- Installer.
- Upgrade path.
- Rollback path.
- Application storage.
- Crash recovery.
- Secure IPC.
- Navigation and shortcuts.
- Chart rendering and interaction.
- Persian RTL.
- Performance and memory testing.
- Reproducible unsigned/signed artifact status.
- Installation and upgrade tests on an actual Windows environment.

A packaging configuration is not proof of a working Windows application.

## D20. Performance

Create a repeatable benchmark protocol.

Measure:

- Initial load.
- Chart render time.
- Large history rendering.
- Pan and zoom latency.
- Indicator computation.
- Multi-chart workload.
- Replay.
- Memory growth.
- API latency.
- Import/export.
- Startup and recovery.
- Android and Windows performance.

Record environment, CPU, RAM, GPU, runtime, fixture, sample count, p50, p95, minimum, maximum and mean.

Use at least 100 samples for reported measurements and one warm-up request where applicable.

The previously proposed 40,000-bar/2-second and 1,000-bar/100-ms targets remain provisional until owner-approved. Measure actual performance; do not silently convert a provisional target into a mandatory pass/fail rule.

## D21. Security

Implement and test:

- Authentication and authorization boundaries.
- Secure storage.
- API protection.
- Input validation.
- Dependency and supply-chain review.
- XSS/CSRF and relevant application threats.
- Desktop IPC isolation.
- Mobile storage protection.
- Import file validation.
- Strategy and indicator sandboxing.
- Prompt-injection defense.
- Untrusted source isolation.
- Resource exhaustion controls.
- Audit logging.
- Fail-closed behavior.
- Secret handling.

No external document, web page, indicator package or strategy input is trusted merely because it was retrieved successfully.

## D22. Persian and Iran-market support

Treat Persian and Iranian market support as a first-class product capability.

Deliver:

- Complete Persian RTL UI.
- Jalali date display and navigation.
- Correct Gregorian/Jalali conversion.
- TSE/IFB session and holiday handling from declared, versioned calendars.
- Iranian symbol identity and market metadata.
- Persian search and sorting.
- Persian number and price formatting.
- Market-specific timeframe and trading-session semantics.
- Corporate-action and disclosure context where trusted data exists.
- Correct localization on Windows and Android.

Do not claim full TSE coverage without an admitted, verified symbol universe and source coverage evidence.

## D23. Reliability and data integrity

Deliver:

- Deterministic behavior.
- Crash recovery.
- Workspace recovery.
- API failure isolation.
- Source freshness monitoring.
- Data quality reports.
- Typed failure reasons.
- Retry and idempotency.
- Backup/restore.
- Version compatibility.
- No silent trust upgrades.
- No stale-data presentation as current.
- Reproducible artifact provenance.
- Observability and kill switches.

## D24. Import, export and research artifacts

Deliver:

- CSV and supported structured data imports.
- Workspace file import/export.
- Drawings and indicator package export.
- Strategy source and version export.
- Backtest and WFO reports.
- Research run artifacts.
- Evidence bundles.
- Reproducibility manifests.
- Checksums and version metadata.
- Clear compatibility and migration behavior.

---

# PART E — RADAR BOURSE AI ROADMAP INTEGRATION

RADAR CHART must become an intelligent research surface within the larger RADAR BOURSE intelligence architecture, without losing independence.

## E1. AI-1 — Central Brain Foundation

Build the chart-facing Central Intelligence interface for:

- Market observer.
- Chart interpreter.
- Regime/context analysis.
- Opportunity clustering.
- Filter intelligence.
- Risk context.
- Company context.
- Evidence retrieval.
- Explanation and synthesis.
- Governed orchestration.

The chart must expose typed, versioned inputs and outputs to the brain.

## E2. AI-2 — Research Loop

Reuse and harden the existing Research Loop.

Integrate chart-specific hypotheses, indicators, strategies and chart patterns as research candidates.

G2 continues to block real-data AI-2 execution until independent validation and owner acceptance.

Before G2, design, schemas, synthetic/paper tests and safe dry-runs may proceed under the existing rules.

Do not claim G2 is implemented merely because its governance specification exists.

## E3. AI-MA — Multi-Agent Runtime

Build the controlled multi-agent architecture:

- One Central Orchestrator.
- Maximum two hierarchy levels initially.
- Bounded specialist count.
- Agent-as-tool default.
- No peer-to-peer global state negotiation.
- No autonomous agent spawning.
- Bounded parallel execution.
- One canonical RunContext.
- One provenance model.
- Artifact-first exchange.
- Traceable handoffs and tool operations.
- Budget, timeout and cancellation controls.
- Failure isolation and recovery.

Potential specialist capabilities include:

- Chart Structure Interpreter.
- Technical Analysis Researcher.
- Indicator and Strategy Researcher.
- Quantitative Validation Specialist.
- Market Regime Analyst.
- Company/Fundamental Intelligence.
- External Source and Filing Intelligence.
- Learning and Challenge Specialist.
- Product Intelligence Auditor.

These are logical capabilities. Instantiate runtime agents only where their distinct value is demonstrated.

## E4. AI-3 — Research Memory

Implement:

- Immutable research episodes.
- Versioned semantic knowledge.
- Strategy/indicator findings.
- Market-regime observations.
- Failed hypothesis records.
- Reproducibility references.
- Outcome-linked predictions.
- Search and retrieval.
- Provenance and retention policy.

Never rewrite historical research evidence.

## E5. AI-4 — Governed Generation

Support generation of:

- Indicator specifications.
- Strategy specifications.
- RSL programs.
- Screening conditions.
- Research hypotheses.
- Chart-analysis templates.

Every generated candidate must pass:

Sandbox → Validation → Deterministic Evaluation → Lifecycle → Human Approval.

No direct production mutation or automatic promotion.

## E6. AI-5 — Proactive Intelligence

Design governed scheduled and event-triggered monitoring for:

- User-approved watchlists.
- Chart and market anomalies.
- Indicator and strategy events.
- Material disclosures.
- Research result maturity.
- Data freshness.
- Product quality.

Monitoring must use an explicit source universe, schedules/triggers, rate limits, budgets, retries, idempotency, observability and a kill switch.

Keep scheduler execution disabled until authorized.

Do not claim universal coverage of the internet. Report actual source coverage and gaps.

## E7. AI-6 — External and Fundamental Intelligence

Build a versioned source registry and company intelligence integration.

Use primary sources where available:

- Exchange and regulator disclosures.
- Issuer reports.
- Official financial statements.
- Audited reports.
- Official company information.
- Approved corroborating public sources.

Every fact must preserve:

- Source identity and URL.
- Publisher.
- Retrieval time.
- Publication time.
- Effective reporting period.
- Currency and unit.
- Filing/version/restatement state.
- Audit status.
- Trust class.
- Conflict and corroboration status.
- Point-in-time eligibility.

Keep extraction separate from interpretation. Contradictions remain explicit until deterministic reconciliation or human review resolves them.

All external content is untrusted. Prompt-injection defense, source verification, tool boundaries and Two-Key Rule are mandatory.

## E8. AI-7 — Continuous Learning and Product Intelligence

Implement recurring, bounded product evaluation.

Evaluate:

- Chart usability and task completion.
- Performance and rendering.
- Data trust and freshness.
- Indicator and strategy quality.
- AI analysis quality.
- Research reproducibility.
- Reliability and failure recovery.
- Security.
- Platform behavior.
- Prediction calibration after outcomes mature.

Each improvement proposal must contain:

- Baseline.
- Evidence.
- Expected impact.
- Uncertainty.
- Cost.
- Risk.
- Evaluation design.
- Rollback plan.

No automated production changes or release.

## E9. Prediction-to-outcome feedback

Every eligible prediction must be timestamped before its outcome and linked to:

- Evidence cutoff.
- Dataset version.
- Hypothesis.
- Outcome horizon.
- Expected event/result.
- Actual matured outcome.
- Error decomposition.
- Calibration and drift analysis.

Do not evaluate immature labels as final outcomes. Never leak future data into historical research.

---

# PART F — COMPETITIVE STRATEGY: FARAZ CHART AND TRADINGVIEW

The goal is not to copy proprietary code, content, UI assets or protected implementation details.

The goal is to deliver the relevant user-facing capabilities and then differentiate through evidence-driven intelligence.

## F1. Faraz Chart

Review the current public product and its relevant feature set. In particular, investigate:

- Iranian-market support.
- Jalali calendar and local trading sessions.
- Market-specific indicators.
- Multi-chart workflows.
- Watchlists.
- Alerts.
- Replay.
- Analysis save/load.
- Persian UX.
- Market reputation and practical workflows.

Do not assume historical observations are still current. Re-check public evidence and access dates.

## F2. TradingView

Review:

- Chart breadth.
- Timeframes.
- Multi-chart layouts.
- Drawing tools.
- Indicators.
- Pine ecosystem and scripting.
- Replay.
- Alerts.
- Watchlists and screener.
- MTF.
- Strategy testing.
- Backtesting and risk tools.
- Mobile and desktop experience.
- Performance and reliability.

Do not claim feature parity from a superficial UI resemblance.

## F3. Benchmark rules

Maintain:

- `docs/benchmark/STATUS.md`
- `docs/benchmark/RESULTS.md`
- `docs/benchmark/TEST_PROTOCOL.md`
- `docs/benchmark/COMPETITIVE.md`
- `docs/benchmark/GAP_ANALYSIS.md`
- `docs/benchmark/OWNER_MATRIX_MAPPING.md`

Every capability claim must state:

- Status.
- Source path.
- Test path.
- Exact commit SHA.
- CI run.
- Runtime/browser/device evidence where relevant.
- Known limitations.

A dimension may not be `IMPLEMENTED_TESTED` without a feature-specific passing test on the pushed SHA.

A benchmark superiority claim requires repeatable, independently verifiable measurements against a documented baseline.

No unsupported marketing claims.

---

# PART G — DEPENDENCY-FIRST IMPLEMENTATION ORDER

Do not execute randomly. Maintain the following dependency order, adapting only through a documented architecture decision.

## Stage 0 — P0: Repository truth and architecture

- Complete forensic review.
- Reconcile documents.
- Verify import integrity.
- Inventory APIs, modules and tests.
- Establish clean baseline.
- Create owner-matrix mapping.
- Identify actual platform toolchains.
- Define acceptance and benchmark protocols.

## Stage 1 — Independent product foundation

- Independent service startup.
- API contracts.
- Data trust and provenance.
- Error handling.
- Workspace persistence.
- Platform-neutral chart-core.
- Versioning and artifact model.
- Governance assertions.

## Stage 2 — Chart correctness and primary UX

- Chart types.
- Timeframes.
- Indicator correctness.
- Drawings.
- Multi-chart layouts.
- Workspace lifecycle.
- Real browser rendering.
- Persian RTL.

## Stage 3 — Advanced chart interaction

- Replay UI and synchronized replay.
- MTF.
- Alerts.
- Watchlists.
- Screener.
- Import/export.
- Detachable windows.
- Keyboard shortcuts and usability.

## Stage 4 — Quantitative research

- RSL.
- Strategy editor.
- Deterministic backtest.
- Execution model.
- Walk-forward/OOS.
- Robustness.
- Risk analytics.
- Reproducibility and research artifacts.

## Stage 5 — Platform delivery

- Windows application.
- Android application.
- Platform-specific storage and recovery.
- Install/upgrade/rollback.
- Device and browser validation.
- Performance and security.

## Stage 6 — AI-1 Central Brain

- Typed chart-analysis contract.
- Evidence-linked interpretation.
- Market regime context.
- Risk context.
- Advisory result model.
- Provenance.

## Stage 7 — AI-2 and AI-MA

- Research Loop integration.
- Thin Governor.
- Central Orchestrator.
- Capability registry.
- Bounded specialists.
- Artifact-first exchange.
- Tracing and observability.
- Independent validation.
- Preserve G2.

## Stage 8 — AI-3 and AI-4

- Research memory.
- Governed indicator generation.
- Governed RSL/strategy generation.
- Sandbox and lifecycle.
- Human approval.

## Stage 9 — AI-5 and AI-6

- Proactive monitoring design.
- Source registry.
- External intelligence.
- Company and fundamental dossiers.
- Prompt-injection defenses.
- Two-Key Rule.
- Gated execution.

## Stage 10 — AI-7

- Product intelligence.
- Prediction feedback.
- Calibration and drift.
- Whole-product recurring audits.
- Improvement proposals and rollback plans.

## Stage 11 — Final acceptance and release readiness

- Full regression.
- Independent QA.
- Cross-platform verification.
- Benchmark update.
- Security review.
- Documentation and provenance.
- Release artifact verification.
- Owner acceptance package.

G2 remains mandatory before real-data AI-2 execution. No stage may bypass it.

---

# PART H — SKILLS, TOOLS, HOOKS AND AGENT RUNTIME

Before implementation, discover the actual environment.

## H1. Agent runtime discovery

Inspect the installed coding-agent environment for:

- Agent orchestration.
- Delegation and parallel tasks.
- Persistent project context.
- Skills and reusable instructions.
- MCP servers and connected tools.
- Repository and GitHub access.
- Test/build execution.
- Artifact storage.
- Lifecycle hooks.
- Session handoff and recovery.

Do not assume Claude Code, Codex, Cursor, OpenHands or any other runtime is installed unless verified.

## H2. Skill policy

Inventory existing skills first.

Use relevant skills for:

- Repository forensics.
- Python and TypeScript engineering.
- Chart rendering.
- Quantitative finance.
- Numerical testing.
- Security.
- Electron.
- Android.
- Browser automation.
- CI/CD.
- Documentation and benchmarking.

Do not install arbitrary skills or execute unreviewed setup scripts.

For each skill used, record its source, purpose, permissions and relevant version.

## H3. Hook policy

Where the actual runtime supports hooks, configure and test the following lifecycle controls:

1. Before file modification: inspect task ownership, target path, existing content and governance restrictions.
2. After code modification: run relevant syntax checks, formatting and focused tests.
3. Before commit: verify diff, secrets, provenance, tests and documentation.
4. Before push: verify branch, remote, exact base SHA, permissions and owner-gated actions.
5. Before compaction or shutdown: write an exact persistent handoff.
6. Stop hook: prevent a false completion claim if required tests, evidence or reports are missing.

Hooks must not secretly bypass approvals or run destructive commands.

## H4. Agent communication

Use one canonical task registry and RunContext.

Every delegated task must specify:

- Task ID.
- Owner.
- Objective.
- Allowed paths.
- Forbidden paths.
- Dependencies.
- Tools.
- Budget and timeout.
- Acceptance tests.
- Required artifacts.
- Failure behavior.

Large results must be exchanged through artifacts and references, not copied into long agent messages.

Do not allow specialists to modify the same files concurrently without an explicit ownership transfer.

---

# PART I — ENGINEERING EXECUTION AND CONTINUATION RULES

## I1. Actual implementation is mandatory

Do not return another roadmap as the primary deliverable.

For every executable task:

1. Inspect existing implementation.
2. Reproduce the defect or missing behavior.
3. Write or update the feature.
4. Add tests that fail when the behavior is broken.
5. Run focused tests.
6. Run relevant regression suites.
7. Build the affected product.
8. Verify the behavior through its real interface.
9. Update documentation and capability status.
10. Commit on an authorized working branch.
11. Verify remote read-back and CI.
12. Continue with the next dependency.

## I2. Work continuously, but do not bypass real blockers

Continue until:

- All executable tasks are completed and accepted; or
- The remaining task requires an owner-controlled decision, unavailable signing material, external entitlement, platform device or explicit authorization.

A blocker does not justify stopping unrelated work.

For every blocker:

- Record its exact reason.
- Identify the evidence proving it.
- State what is needed from the owner.
- Continue all independent tasks.
- Do not repeatedly retry a task that cannot progress.
- Do not fabricate a substitute or mark it complete.

## I3. Git discipline

- Refresh both repositories before each major integration.
- Work in dedicated, descriptive branches.
- Preserve existing branches and PRs.
- Use forward-only commits.
- Do not amend, rebase or rewrite shared history.
- Never force-push.
- Never merge or deploy without explicit owner approval.
- Do not alter branch protection or repository settings.
- Preserve imported-source integrity.
- Record exact commit SHAs in reports.
- Verify the remote state after every authorized push.

## I4. Test discipline

Run tests from a clean checkout.

Required test layers:

- Unit tests.
- Numerical reference tests.
- API contract tests.
- Integration tests.
- Browser E2E.
- Real rendering checks.
- Windows tests.
- Android tests.
- Security tests.
- Governance tests.
- Import/export round-trip tests.
- Performance benchmarks.
- Recovery and failure-path tests.

No test may be removed, weakened or skipped merely to obtain a green CI.

If an upstream test is truly website-only, document the exact reason and provide an equivalent independent chart-product acceptance test where appropriate.

## I5. Real interface acceptance

A test that asserts only that a file, string, class or function exists does not prove a user-facing feature.

For UI capabilities, test actual user actions through a real browser or platform runtime.

For chart rendering, verify actual pixels/canvas behavior, not only DOM state.

For Windows and Android, verify real builds and installable artifacts. If hardware/toolchains are unavailable, record the exact limitation and do not claim platform completion.

---

# PART J — DOCUMENTATION AND EVIDENCE CONTRACT

Maintain documentation as executable project truth.

At minimum, keep these documents current:

- `README.md`
- `README.fa.md`
- `docs/STATUS.md`
- `docs/CHANGELOG.md`
- `docs/architecture/`
- `docs/execution/`
- `docs/benchmark/`
- `docs/ai/`
- `docs/qa/`
- `docs/security/`
- `docs/release/`

Each feature must have:

- Requirement ID.
- Implementation path.
- API contract.
- Test path.
- CI evidence.
- Exact SHA.
- Runtime/platform evidence.
- Limitations.
- Owner approval state, if applicable.

Use honest status values. Do not upgrade a status because the implementation file exists.

Every report must distinguish:

- Implemented.
- Tested.
- CI verified.
- Browser/device verified.
- Blocked.
- Owner-gated.
- Provisional.
- Unverified.

Never equate these states.

---

# PART K — DEFINITION OF DONE

The project is not complete merely because CI is green.

The final acceptance package must prove:

1. RADAR CHART operates independently of the RADAR BOURSE website.
2. All 24 original owner-defined dimensions have explicit status and traceability.
3. All required chart constructions preserve their mathematical semantics.
4. The chart is validated through real browser rendering and interaction.
5. Core chart, drawing, workspace, replay and MTF workflows are usable.
6. Indicator and strategy systems are deterministic and safe.
7. Backtest, WFO/OOS and risk calculations are reproducible.
8. Watchlists, screener, alerts and import/export meet their acceptance criteria.
9. Windows application build and target-machine acceptance are evidenced.
10. Android application build and device acceptance are evidenced.
11. Persian RTL and Iranian market behavior are tested.
12. AI chart analysis is evidence-grounded and honest about unavailable inputs.
13. AI strategy generation follows sandbox and approval gates.
14. Research Loop and memory preserve provenance and immutability.
15. Multi-agent orchestration is bounded, observable and recoverable.
16. External intelligence respects source provenance, injection defense and Two-Key Rule.
17. Product Intelligence proposes improvements without autonomous production mutation.
18. Security, reliability and performance have reproducible evidence.
19. All documentation reflects the actual GitHub state.
20. Independent QA signs off on each accepted dimension.
21. No owner-gated item is represented as complete without owner approval.

No global completion percentage is allowed unless an owner-approved weighting model exists.

---

# PART L — FINAL DELIVERY REPORT TO THE OWNER

When the execution reaches an acceptance checkpoint, produce a detailed Persian report with:

1. Executive summary.
2. Exact repository and branch state.
3. Baseline and final SHAs.
4. Work completed in this execution stage.
5. Work remaining.
6. Each of the 24 dimensions and its evidence-based status.
7. AI roadmap progress from AI-1 through AI-7.
8. Multi-agent architecture and actual runtime capabilities.
9. Windows and Android build/acceptance status.
10. Test commands and exact results.
11. CI run IDs and conclusions.
12. Benchmark results and limitations.
13. Security and governance findings.
14. Owner decisions and access still required.
15. Exact next execution tasks.
16. Links to PRs, commits, reports and artifacts.
17. A clear statement of what is implemented but not yet independently verified.

Do not hide failures or blockers. Do not claim completion beyond evidence.

**Start now with Part B. Then create the task registry, assign the six workstreams, and begin implementation in dependency order. Do not stop after the audit or roadmap. Continue through coding, tests, integration, documentation and independent acceptance for every task that can be executed safely.**