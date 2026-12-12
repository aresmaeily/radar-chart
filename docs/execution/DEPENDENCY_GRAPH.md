# DEPENDENCY GRAPH

Version 1.0.0 — 2026-12-12. Generated from the same task list as `MASTER_TASK_REGISTER.md` (validated: every dependency exists, no cycles, no task depends on a later stage).

## Mermaid

```mermaid
flowchart LR
  subgraph S0[Stage 0]
    T001["T-001 A2"]
    T002["T-002 A2"]
    T003["T-003 A2"]
    T004["T-004 Owner"]
    T005["T-005 Owner"]
    T006["T-006 A6"]
  end
  subgraph S1[Stage 1]
    T010["T-010 A3"]
    T011["T-011 A4"]
    T012["T-012 A4"]
    T013["T-013 A4"]
    T014["T-014 A4"]
    T015["T-015 A4"]
    T016["T-016 A1"]
    T017["T-017 A6"]
    T084["T-084 A6"]
  end
  subgraph S2[Stage 2]
    T020["T-020 A4"]
    T021["T-021 A3"]
    T022["T-022 A3"]
    T023["T-023 A4"]
    T024["T-024 A4"]
    T025["T-025 A4"]
    T026["T-026 A4"]
    T027["T-027 A4"]
    T028["T-028 A4"]
    T029["T-029 A3"]
    T030["T-030 A3"]
    T031["T-031 A3"]
    T032["T-032 A3"]
    T033["T-033 A3"]
    T034["T-034 A3"]
    T035["T-035 A6"]
    T036["T-036 A3"]
    T037["T-037 A3"]
    T038["T-038 A3"]
    T039["T-039 A6"]
    T040["T-040 A3"]
    T041["T-041 A4"]
    T042["T-042 A3"]
    T043["T-043 A4"]
    T044["T-044 A4"]
    T045["T-045 A3"]
    T046["T-046 A4"]
    T047["T-047 A4"]
    T048["T-048 A4"]
  end
  subgraph S3[Stage 3]
    T050["T-050 A3"]
    T051["T-051 A3"]
    T052["T-052 A4"]
    T053["T-053 A3"]
    T054["T-054 A4"]
    T055["T-055 A3"]
    T056["T-056 A3"]
    T057["T-057 A4"]
    T058["T-058 A4"]
    T059["T-059 A3"]
    T060["T-060 A3"]
    T061["T-061 A4"]
    T062["T-062 A4"]
    T063["T-063 A3"]
    T064["T-064 A3"]
  end
  subgraph S4[Stage 4]
    T070["T-070 A3"]
    T071["T-071 A3"]
    T072["T-072 A4"]
    T073["T-073 A4"]
    T074["T-074 A4"]
  end
  subgraph S5[Stage 5]
    T080["T-080 A3"]
    T081["T-081 A3"]
    T082["T-082 A3"]
    T083["T-083 A6"]
  end
  subgraph S6[Stage 6]
    T090["T-090 A5"]
    T091["T-091 A5"]
    T092["T-092 A3"]
  end
  subgraph S7[Stage 7]
    T093["T-093 A5"]
  end
  subgraph S8[Stage 8]
    T094["T-094 A5"]
    T095["T-095 A5"]
  end
  subgraph S9[Stage 9]
    T096["T-096 A5"]
  end
  subgraph S10[Stage 10]
    T097["T-097 A5"]
  end
  subgraph S11[Stage 11]
    T100["T-100 A2"]
    T101["T-101 A1"]
  end
  T001 --> T003
  T002 --> T003
  T006 --> T010
  T011 --> T012
  T014 --> T013
  T084 --> T013
  T012 --> T015
  T004 --> T017
  T011 --> T020
  T010 --> T021
  T010 --> T022
  T043 --> T024
  T012 --> T024
  T026 --> T027
  T010 --> T029
  T010 --> T030
  T010 --> T031
  T010 --> T032
  T033 --> T034
  T010 --> T035
  T030 --> T035
  T010 --> T036
  T036 --> T037
  T034 --> T038
  T037 --> T039
  T010 --> T040
  T041 --> T042
  T010 --> T042
  T012 --> T044
  T044 --> T045
  T010 --> T045
  T044 --> T046
  T044 --> T047
  T044 --> T048
  T010 --> T050
  T037 --> T051
  T050 --> T051
  T050 --> T053
  T043 --> T054
  T010 --> T055
  T012 --> T056
  T057 --> T056
  T012 --> T057
  T057 --> T058
  T061 --> T058
  T012 --> T059
  T059 --> T060
  T044 --> T060
  T027 --> T061
  T027 --> T062
  T037 --> T063
  T010 --> T064
  T012 --> T070
  T012 --> T071
  T073 --> T074
  T012 --> T080
  T080 --> T081
  T004 --> T081
  T012 --> T082
  T010 --> T083
  T006 --> T083
  T012 --> T090
  T090 --> T091
  T091 --> T092
  T010 --> T092
  T090 --> T093
  T093 --> T094
  T094 --> T095
  T070 --> T095
  T073 --> T095
  T094 --> T096
  T096 --> T097
  T004 --> T100
  T100 --> T101
```

## Critical paths (longest dependency chains)

- T-011 → T-012 → T-090 → T-093 → T-094 → T-096 → T-097 (length 7)
- T-011 → T-012 → T-090 → T-093 → T-094 → T-095 (length 6)
- T-011 → T-012 → T-090 → T-093 → T-094 → T-096 (length 6)
- T-006 → T-010 → T-036 → T-037 → T-039 (length 5)
- T-006 → T-010 → T-036 → T-037 → T-051 (length 5)
- T-006 → T-010 → T-036 → T-037 → T-063 (length 5)

## Unblocked now (no open dependencies)

- T-006 (A6, P0): Real-browser E2E harness (Playwright 1.66 + cached chromium-1259) loading apps/web/dist
- T-011 (A4, P0): Timeframe-aware FixtureAdapter (DEF-A2-004)
- T-014 (A4, P1): Persist lifecycle + package registries (DEF-A2-007)
- T-016 (A1, P3): LICENSE file + NOTICE covers apps/web/vendor LWC copy (DEF-A2-010)
- T-023 (A4, P1): Derived construction parity JS vs upstream derived_charts.py
- T-025 (A4, P1): Tick-fixture aggregation tests test_timeframe_aggregation_<tf>, test_no_mixed_bar_modes
- T-026 (A4, P1): Restore upstream catalog parity: OBV, VWAP, New High Rate, A/D Line (DEF-A2-013)
- T-028 (A4, P1): Independent references for RSI/MACD/Bollinger/Stochastic + 6 owner fixtures (constant, rising, falling, zero-volume, missing, extreme)
- T-033 (A3, P1): Drawing undo/redo command stack + lock/group
- T-041 (A4, P0): Jalali ↔ Gregorian conversion library with reference vectors
- T-043 (A4, P1): TSE/IFB declared, versioned session & holiday calendars (product-owned data; reuse market_calendar.py model) (DEF-A2-017)
- T-052 (A4, P1): Replay no-lookahead across indicators, drawings and strategy signals (test_replay_no_lookahead_bar_<N>)
- T-072 (A4, P1): Backtest owner protocol: 1 000-bar reference within 1e-6; test_backtest_no_lookahead; test_backtest_rejected_trades_logged
- T-073 (A4, P2): Surface walk-forward efficiency + fold table in envelope; test_wfo_window_separation, test_wfo_reproducibility
- T-084 (A6, P1): Threat model + security tests (authZ, XSS in drawing text, import validation, CORS, rate limits, prompt-injection)

## Owner-gated / blocked roots

- T-004 push access + CI (H-05) gates every "CI verified" claim and T-017, T-081, T-100.
- T-005 full owner matrix (OD-Q2) gates final wording of OD-15..OD-24 acceptance.
- H-04 (Windows/Android hosts, signing) blocks T-081, T-082 acceptance.
- OD-Q3 (10R semantics) should be answered before T-020 is accepted; T-020 ports upstream semantics as the default.
- OD-Q5 (auth model) shapes T-013.
- LLM/AI-2 gates (closed) bound T-095/T-096: they can be built and tested only against deterministic or mocked providers.
