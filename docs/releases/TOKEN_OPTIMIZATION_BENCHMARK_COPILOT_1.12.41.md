# Falco Factory 1.12.41 — prompt optimization benchmark

**Source:** `copilot/` (canonical authoring source is `copilot/`; `falco_configuration/` is an import candidate and is measured separately).  
**Cases:** 60 (36 live scenarios, 3 workflows, 8 manual checks, 10 focused knowledge probes and 3 successful action-result continuations).

## Corpus and results

| Metric | Baseline | Optimized |
|---|---:|---:|
| Median estimated input tokens / case | 15,880 | 6,998 |
| Mean estimated input tokens / case | 15,896 | 7,001 |
| P95 estimated input tokens / case | 16,232 | 7,651 |

- Median per-case reduction: **56.6%**
- Mean per-case reduction: **56%**
- Reduction from baseline median to optimized median: **55.9%**
- Context budget exceeded (safe full-context fallback): 3 cases.
- Action schema mode: 7 directory-only, 53 selective, 0 all schemas.

## Per-case results

| Case | Type | Baseline | Optimized | Reduction | Action schemas | Instruction fallback | Knowledge fallback |
|---|---|---:|---:|---:|---:|---|---|
| UC-STUDIO-NAVIGATE | live | 16141 | 6665 | 58.7% | 1 | retrieved | retrieved |
| UC-STUDIO-CONNECTIONS-LIST | live | 15804 | 6036 | 61.8% | 1 | covered_by_always_on | retrieved |
| UC-STUDIO-CONNECTIONS-VERIFY | live | 15919 | 6553 | 58.8% | 1 | covered_by_always_on | retrieved |
| UC-STUDIO-PROJECTS-LIST | live | 15842 | 6503 | 59% | 1 | retrieved | retrieved |
| UC-STUDIO-PROJECT-INSPECT | live | 15846 | 7680 | 51.5% | 1 | retrieved | retrieved |
| UC-STUDIO-WORKERS-DISCOVER | live | 16005 | 7229 | 54.8% | 1 | retrieved | retrieved |
| UC-STUDIO-WORKER-INSPECT | live | 16050 | 7541 | 53% | 1 | retrieved | retrieved |
| UC-STUDIO-WORKER-LOAD | live | 16210 | 7029 | 56.6% | 1 | retrieved | retrieved |
| UC-STUDIO-PROJECT-REMOTE-STATE | live | 15875 | 7243 | 54.4% | 2 | retrieved | retrieved |
| UC-STUDIO-PROJECT-OPERATIONS | live | 15893 | 6751 | 57.5% | 1 | retrieved | retrieved |
| UC-STUDIO-CREATE-CONFIGURE | live | 16029 | 7553 | 52.9% | 1 | retrieved | retrieved |
| UC-STUDIO-PROJECT-RUN-CURRENT | live | 15746 | 6860 | 56.4% | 1 | retrieved | retrieved |
| UC-STUDIO-PROJECT-DELETE-LOCAL | live | 15665 | 6875 | 56.1% | 1 | retrieved | retrieved |
| UC-STUDIO-TEST-LAB-START | live | 15739 | 6728 | 57.3% | 1 | retrieved | retrieved |
| UC-CONNECTION-PROFILE-ID-DISAMBIGUATION | live | 16065 | 6815 | 57.6% | 2 | covered_by_always_on | retrieved |
| UC-REMOTE-WORKER-LOAD-FLOW | live | 16414 | 7671 | 53.3% | 5 | retrieved | retrieved |
| UC-LOCAL-PROJECT-REVIEW-FLOW | live | 16210 | 7567 | 53.3% | 5 | retrieved | retrieved |
| UC-CREATE-FROM-OTHER-TAB | live | 16120 | 7230 | 55.1% | 2 | retrieved | retrieved |
| UC-CREATE-FROM-CREATE | live | 16105 | 6473 | 59.8% | 1 | retrieved | retrieved |
| LIVE-RUN-DEPLOY | live | 15546 | 6493 | 58.2% | 1 | retrieved | retrieved |
| LIVE-RUN-UPDATE | live | 15714 | 6670 | 57.6% | 1 | retrieved | retrieved |
| LIVE-NAV-MANAGE | live | 15936 | 6747 | 57.7% | 1 | retrieved | retrieved |
| LIVE-NAV-CONNECTIONS | live | 15629 | 6685 | 57.2% | 1 | retrieved | retrieved |
| LIVE-CANCEL-WORKER-LOAD | live | 16232 | 7016 | 56.8% | 1 | retrieved | retrieved |
| LIVE-CANCEL-CREATE-CONFIGURE | live | 16051 | 7575 | 52.8% | 1 | retrieved | retrieved |
| LIVE-CANCEL-PROJECT-RUN_CURRENT | live | 15589 | 7220 | 53.7% | 1 | retrieved | retrieved |
| LIVE-CANCEL-PROJECT-DELETE_LOCAL | live | 15687 | 6897 | 56% | 1 | retrieved | retrieved |
| LIVE-CANCEL-TEST_LAB-START | live | 15761 | 6750 | 57.2% | 1 | retrieved | retrieved |
| LIVE-CANCEL-DEPLOY | live | 15562 | 6509 | 58.2% | 1 | retrieved | retrieved |
| LIVE-CANCEL-UPDATE | live | 15730 | 6686 | 57.5% | 1 | retrieved | retrieved |
| LIVE-LOAD-ERROR | live | 16210 | 7029 | 56.6% | 1 | retrieved | retrieved |
| LIVE-LOAD-UNKNOWN | live | 16210 | 7029 | 56.6% | 1 | retrieved | retrieved |
| LIVE-EXPLAIN-PROD-READY | live | 15531 | 5134 | 66.9% | 0 | covered_by_always_on | retrieved |
| LIVE-UI-NAVIGATE-SEMANTIC | live | 16063 | 7365 | 54.1% | 1 | retrieved | retrieved |
| LIVE-UI-NAVIGATE-CROSS-WORKSPACE | live | 16018 | 7294 | 54.5% | 2 | retrieved | retrieved |
| LIVE-UI-NAVIGATE-EXPAND | live | 15714 | 7052 | 55.1% | 1 | retrieved | retrieved |
| WF-REMOTE-WORKER-LOAD-FLOW | workflow | 16166 | 7592 | 53% | 5 | retrieved | retrieved |
| WF-LOCAL-PROJECT-REVIEW-FLOW | workflow | 16178 | 7571 | 53.2% | 3 | retrieved | retrieved |
| WF-CREATE-FROM-OTHER-TAB | workflow | 16035 | 7400 | 53.9% | 2 | retrieved | retrieved |
| MAN-01-STUDIO-NAVIGATION | manual | 15880 | 7547 | 52.5% | 2 | retrieved | retrieved |
| MAN-02-REMOTE-WORKER-FLOW | manual | 16152 | 7545 | 53.3% | 5 | retrieved | retrieved |
| MAN-03-LOCAL-PROJECT-REVIEW | manual | 15801 | 7540 | 52.3% | 4 | retrieved | retrieved |
| MAN-04-CREATE-FROM-OTHER-WORKSPACE | manual | 15911 | 7628 | 52.1% | 3 | retrieved | retrieved |
| MAN-05-GENERATE-DEPLOY-UPDATE | manual | 15704 | 7351 | 53.2% | 3 | retrieved | retrieved |
| MAN-06-DELETE-LOCAL-COPY | manual | 15635 | 6708 | 57.1% | 0 | retrieved | retrieved |
| MAN-07-ISOLATED-TEST-LAB | manual | 15838 | 6031 | 61.9% | 1 | retrieved | retrieved |
| MAN-08-CONFIRMATION-CANCELLATION | manual | 15731 | 7480 | 52.5% | 5 | retrieved | retrieved |
| KB-REMOTE-INSPECT | knowledge | 16146 | 7316 | 54.7% | 2 | retrieved | retrieved |
| KB-LOCAL-PROJECTS | knowledge | 15764 | 6004 | 61.9% | 1 | retrieved | retrieved |
| KB-CONNECTIONS | knowledge | 15872 | 5947 | 62.5% | 2 | covered_by_always_on | retrieved |
| KB-CREATE | knowledge | 15974 | 6799 | 57.4% | 1 | retrieved | retrieved |
| KB-TEST-LAB | knowledge | 15761 | 5954 | 62.2% | 1 | retrieved | retrieved |
| KB-DELETE-SCOPE | knowledge | 16026 | 6731 | 58% | 0 | retrieved | retrieved |
| KB-ACTION-RESULT | knowledge | 14550 | 4107 | 71.8% | 0 | policy_only_query | policy_only_query |
| KB-PRIVACY | knowledge | 15481 | 6334 | 59.1% | 0 | covered_by_always_on | retrieved |
| KB-FALLBACK | knowledge | 15700 | 6167 | 60.7% | 0 | retrieved | retrieved |
| KB-GENERAL | knowledge | 15695 | 13290 | 15.3% | 0 | broad_query_full_context | broad_query_full_context |
| CONT-REMOTE-WORKER | continuation | 16425 | 7651 | 53.4% | 3 | retrieved | retrieved |
| CONT-CREATE | continuation | 16042 | 7223 | 55% | 1 | retrieved | retrieved |
| CONT-LOCAL-REVIEW | continuation | 16417 | 6998 | 57.4% | 3 | retrieved | retrieved |

## Interpretation and limits

This benchmark uses Factory's deterministic `estimateTokens` heuristic to compare prompt assembly, not an OpenAI/Anthropic/Gemini tokenizer. The baseline reproduces the v1.14.0 prompt shape: full Instructions, full Knowledge, the complete action manifest and legacy Examples retrieval. The optimized side measures the new core policy, mandatory sections, selected Markdown chunks, compact action directory plus selected full schemas, and conservative Examples retrieval.

It does **not** prove answer quality, task success, safety equivalence or provider-billed savings. No live provider calls were made. Before enabling the runtime on a real Worker, run the existing deterministic qualification suites and the 36 live scenarios against a controlled test environment, then compare provider-reported input tokens by request (including schema repair and fallback). The telemetry now records each reported provider request separately and keeps logical-request totals distinct.

A broad business question, low-confidence retrieval, unstructured source, small corpus or exhausted mandatory budget deliberately falls back to complete source content rather than silently truncating it. A clearly general request receives core policy and always-on safety sections without unrelated operational playbooks. A successful action-result continuation selects only remaining actions relevant to the original goal; terminal results expose no action schemas.
