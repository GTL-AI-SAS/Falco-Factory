# Falco Factory 1.12.41 — prompt optimization benchmark

**Source:** `falco_configuration/` (canonical authoring source is `copilot/`; `falco_configuration/` is an import candidate and is measured separately).  
**Cases:** 60 (36 live scenarios, 3 workflows, 8 manual checks, 10 focused knowledge probes and 3 successful action-result continuations).

## Corpus and results

| Metric | Baseline | Optimized |
|---|---:|---:|
| Median estimated input tokens / case | 17,822 | 7,367 |
| Mean estimated input tokens / case | 17,824 | 7,492 |
| P95 estimated input tokens / case | 18,139 | 7,763 |

- Median per-case reduction: **58.7%**
- Mean per-case reduction: **58%**
- Reduction from baseline median to optimized median: **58.7%**
- Context budget exceeded (safe full-context fallback): 9 cases.
- Action schema mode: 7 directory-only, 53 selective, 0 all schemas.

## Per-case results

| Case | Type | Baseline | Optimized | Reduction | Action schemas | Instruction fallback | Knowledge fallback |
|---|---|---:|---:|---:|---:|---|---|
| UC-STUDIO-NAVIGATE | live | 18009 | 7527 | 58.2% | 1 | retrieved | retrieved |
| UC-STUDIO-CONNECTIONS-LIST | live | 17798 | 6490 | 63.5% | 1 | covered_by_always_on | retrieved |
| UC-STUDIO-CONNECTIONS-VERIFY | live | 17905 | 7241 | 59.6% | 1 | retrieved | retrieved |
| UC-STUDIO-PROJECTS-LIST | live | 17759 | 6359 | 64.2% | 1 | retrieved | covered_by_always_on |
| UC-STUDIO-PROJECT-INSPECT | live | 17775 | 7480 | 57.9% | 1 | retrieved | retrieved |
| UC-STUDIO-WORKERS-DISCOVER | live | 17925 | 7136 | 60.2% | 1 | retrieved | retrieved |
| UC-STUDIO-WORKER-INSPECT | live | 17970 | 7322 | 59.3% | 1 | retrieved | retrieved |
| UC-STUDIO-WORKER-LOAD | live | 18099 | 7584 | 58.1% | 1 | retrieved | retrieved |
| UC-STUDIO-PROJECT-REMOTE-STATE | live | 17804 | 7278 | 59.1% | 2 | retrieved | retrieved |
| UC-STUDIO-PROJECT-OPERATIONS | live | 17822 | 6981 | 60.8% | 1 | retrieved | retrieved |
| UC-STUDIO-CREATE-CONFIGURE | live | 17958 | 7409 | 58.7% | 1 | retrieved | retrieved |
| UC-STUDIO-PROJECT-RUN-CURRENT | live | 17675 | 7694 | 56.5% | 1 | retrieved | retrieved |
| UC-STUDIO-PROJECT-DELETE-LOCAL | live | 17594 | 7044 | 60% | 1 | retrieved | retrieved |
| UC-STUDIO-TEST-LAB-START | live | 17668 | 7090 | 59.9% | 1 | retrieved | retrieved |
| UC-CONNECTION-PROFILE-ID-DISAMBIGUATION | live | 18051 | 7123 | 60.5% | 2 | covered_by_always_on | retrieved |
| UC-REMOTE-WORKER-LOAD-FLOW | live | 18316 | 7461 | 59.3% | 5 | covered_by_always_on | retrieved |
| UC-LOCAL-PROJECT-REVIEW-FLOW | live | 18139 | 7367 | 59.4% | 5 | retrieved | retrieved |
| UC-CREATE-FROM-OTHER-TAB | live | 18049 | 7763 | 57% | 2 | retrieved | retrieved |
| UC-CREATE-FROM-CREATE | live | 18034 | 7335 | 59.3% | 1 | retrieved | retrieved |
| LIVE-RUN-DEPLOY | live | 17475 | 7218 | 58.7% | 1 | retrieved | retrieved |
| LIVE-RUN-UPDATE | live | 17643 | 7234 | 59% | 1 | retrieved | retrieved |
| LIVE-NAV-MANAGE | live | 17865 | 7609 | 57.4% | 1 | retrieved | retrieved |
| LIVE-NAV-CONNECTIONS | live | 17558 | 7547 | 57% | 1 | retrieved | retrieved |
| LIVE-CANCEL-WORKER-LOAD | live | 18121 | 7606 | 58% | 1 | retrieved | retrieved |
| LIVE-CANCEL-CREATE-CONFIGURE | live | 17980 | 7431 | 58.7% | 1 | retrieved | retrieved |
| LIVE-CANCEL-PROJECT-RUN_CURRENT | live | 17518 | 7533 | 57% | 1 | retrieved | retrieved |
| LIVE-CANCEL-PROJECT-DELETE_LOCAL | live | 17616 | 7066 | 59.9% | 1 | retrieved | retrieved |
| LIVE-CANCEL-TEST_LAB-START | live | 17690 | 7112 | 59.8% | 1 | retrieved | retrieved |
| LIVE-CANCEL-DEPLOY | live | 17491 | 7234 | 58.6% | 1 | retrieved | retrieved |
| LIVE-CANCEL-UPDATE | live | 17659 | 7250 | 58.9% | 1 | retrieved | retrieved |
| LIVE-LOAD-ERROR | live | 18099 | 7584 | 58.1% | 1 | retrieved | retrieved |
| LIVE-LOAD-UNKNOWN | live | 18099 | 7584 | 58.1% | 1 | retrieved | retrieved |
| LIVE-EXPLAIN-PROD-READY | live | 17460 | 5996 | 65.7% | 0 | covered_by_always_on | retrieved |
| LIVE-UI-NAVIGATE-SEMANTIC | live | 17992 | 7725 | 57.1% | 1 | retrieved | retrieved |
| LIVE-UI-NAVIGATE-CROSS-WORKSPACE | live | 17947 | 7750 | 56.8% | 2 | retrieved | retrieved |
| LIVE-UI-NAVIGATE-EXPAND | live | 17643 | 7291 | 58.7% | 1 | retrieved | retrieved |
| WF-REMOTE-WORKER-LOAD-FLOW | workflow | 18084 | 7501 | 58.5% | 5 | retrieved | covered_by_always_on |
| WF-LOCAL-PROJECT-REVIEW-FLOW | workflow | 18107 | 7482 | 58.7% | 3 | retrieved | retrieved |
| WF-CREATE-FROM-OTHER-TAB | workflow | 17964 | 7007 | 61% | 2 | retrieved | retrieved |
| MAN-01-STUDIO-NAVIGATION | manual | 17809 | 7797 | 56.2% | 2 | retrieved | retrieved |
| MAN-02-REMOTE-WORKER-FLOW | manual | 18054 | 7629 | 57.7% | 5 | retrieved | retrieved |
| MAN-03-LOCAL-PROJECT-REVIEW | manual | 17730 | 7431 | 58.1% | 4 | retrieved | retrieved |
| MAN-04-CREATE-FROM-OTHER-WORKSPACE | manual | 17840 | 7500 | 58% | 3 | retrieved | retrieved |
| MAN-05-GENERATE-DEPLOY-UPDATE | manual | 17698 | 7608 | 57% | 3 | retrieved | retrieved |
| MAN-06-DELETE-LOCAL-COPY | manual | 17564 | 7064 | 59.8% | 0 | retrieved | retrieved |
| MAN-07-ISOLATED-TEST-LAB | manual | 17767 | 6893 | 61.2% | 1 | retrieved | retrieved |
| MAN-08-CONFIRMATION-CANCELLATION | manual | 17660 | 7721 | 56.3% | 5 | retrieved | retrieved |
| KB-REMOTE-INSPECT | knowledge | 18057 | 7709 | 57.3% | 2 | retrieved | retrieved |
| KB-LOCAL-PROJECTS | knowledge | 17693 | 6866 | 61.2% | 1 | retrieved | retrieved |
| KB-CONNECTIONS | knowledge | 17854 | 6874 | 61.5% | 2 | covered_by_always_on | retrieved |
| KB-CREATE | knowledge | 17903 | 7406 | 58.6% | 1 | retrieved | retrieved |
| KB-TEST-LAB | knowledge | 17690 | 6816 | 61.5% | 1 | retrieved | retrieved |
| KB-DELETE-SCOPE | knowledge | 17931 | 7047 | 60.7% | 0 | retrieved | retrieved |
| KB-ACTION-RESULT | knowledge | 16479 | 4969 | 69.8% | 0 | policy_only_query | policy_only_query |
| KB-PRIVACY | knowledge | 17467 | 6255 | 64.2% | 0 | covered_by_always_on | covered_by_always_on |
| KB-FALLBACK | knowledge | 17629 | 7029 | 60.1% | 0 | retrieved | retrieved |
| KB-GENERAL | knowledge | 17611 | 15219 | 13.6% | 0 | broad_query_full_context | broad_query_full_context |
| CONT-REMOTE-WORKER | continuation | 18345 | 7478 | 59.2% | 3 | retrieved | covered_by_always_on |
| CONT-CREATE | continuation | 17971 | 14177 | 21.1% | 1 | retrieved | token_budget |
| CONT-LOCAL-REVIEW | continuation | 18346 | 7615 | 58.5% | 3 | retrieved | retrieved |

## Interpretation and limits

This benchmark uses Factory's deterministic `estimateTokens` heuristic to compare prompt assembly, not an OpenAI/Anthropic/Gemini tokenizer. The baseline reproduces the v1.14.0 prompt shape: full Instructions, full Knowledge, the complete action manifest and legacy Examples retrieval. The optimized side measures the new core policy, mandatory sections, selected Markdown chunks, compact action directory plus selected full schemas, and conservative Examples retrieval.

It does **not** prove answer quality, task success, safety equivalence or provider-billed savings. No live provider calls were made. Before enabling the runtime on a real Worker, run the existing deterministic qualification suites and the 36 live scenarios against a controlled test environment, then compare provider-reported input tokens by request (including schema repair and fallback). The telemetry now records each reported provider request separately and keeps logical-request totals distinct.

A broad business question, low-confidence retrieval, unstructured source, small corpus or exhausted mandatory budget deliberately falls back to complete source content rather than silently truncating it. A clearly general request receives core policy and always-on safety sections without unrelated operational playbooks. A successful action-result continuation selects only remaining actions relevant to the original goal; terminal results expose no action schemas.
