# Falco Studio Copilot — manual acceptance status snapshot

**Snapshot date:** 2026-12-04  
**Source:** user-observed Studio runs summarized in `FALCO_STUDIO_ENGINEERING_HANDOFF_2026-12-04.md`  
**Scope:** existing `falco-studio-copilot` Worker; protocol v3; 24 acceptance checks

## Status interpretation

- **PASS — observed:** the named behavior was seen in the actual Studio application.
- **PASS with caveat:** the core behavior was seen, but a stated caveat remains.
- **PARTIAL:** only a subset of the check was proven.
- **BLOCKED:** a reproducible defect prevented completion.
- **NOT RUN:** there is no adequate evidence.
- **Automated/source PASS:** deterministic code/test evidence exists, but this is not a manual Studio pass.

This is intentionally a status matrix, not a single `x/24` score. Several items combine multiple behaviors, and some previous PASS labels are based on source/automated validation rather than manual execution. The campaign is **incomplete**.

## A. Identity, deployment and UI integration

| # | Acceptance check | Status | Evidence / remaining work |
|---:|---|---|---|
| 1 | Correct local and remote identity: `falco-studio-copilot`; no `-v2` Worker | PASS — observed | The real Worker identity and local QA directory were distinguished. `v2` remains local QA metadata only. |
| 2 | Exact Cloudflare connection/account selected | PASS with caveat | `Legacy default` / `ceb88be1021f63e301b750e410b80dee` and `fox-main` / `0a5220fa1002c5f33c00f358bf5085b2` were visible and Workers-read verified. No default account had been saved at the time. |
| 3 | Actions, Knowledge and Instructions present and identity-correct | PARTIAL | Local source copies were synchronized; a complete comparison with the live Worker export was not recorded. |
| 4 | All 14 action IDs, schemas, confirmation flags and result fields match | PASS — automated/source | Manifest synchronization and contract validation passed. Recheck the live Worker export in Studio. |
| 5 | Guarded deployment of the existing Worker | PASS — observed | Deployment was accepted after the Release H Wrangler fix. Retain/review the operation evidence before relying on it as a current deployment record. |
| 6 | `/health` HTTP 200, `status: ok`, runtime and protocol | PASS — observed | HTTP 200, runtime 1.12.0 and action protocol 3 were observed. This does not prove all provider/action paths. |
| 7 | Copilot entry point opens correctly | PASS with UI finding | The widget opened, but its visual treatment was poor. Release I/J source styling addresses it; recheck in the actual Windows app. |
| 8 | Same-origin proxy and browser security | PARTIAL | Authenticated local proxy returned 200. Browser-to-Worker direct-call absence and local-token non-forwarding still need browser network evidence. |
| 9 | Spanish-first interaction | PASS — observed | Spanish-first interaction was observed. Continue bilingual regression coverage. |

## B. Studio actions and workflows

| # | Acceptance check | Status | Evidence / remaining work |
|---:|---|---|---|
| 10 | Navigation to Create, Manage and Connections | PASS — observed | Navigation succeeded. An earlier Create attempt showed duplicate/stuck behavior; later attempts succeeded. |
| 11 | Connections listing, verification and account selection | PASS with caveat | Explicit verification passed for both accounts. An earlier Copilot explanation incorrectly described their verification state when no default account was saved. |
| 12 | Local project listing and inspection | PASS — observed | Local inventory returned accurate local Factory metadata. |
| 13 | Remote Worker discovery and inspection | PARTIAL / BLOCKED | Discovery passed with explicit account selection. Inspection continuation timed out four times; the actual inspection action was not evidenced as executed. |
| 14 | Remote Worker load/link without remote mutation | BLOCKED | `falco-load-test` load/link was not conclusively verified. Earlier 409/source-unavailable and latest invalid proposal/continuation failure prevented a trustworthy pass. Recheck local inventory before retry. |
| 15 | Create form configuration/prefill | PASS — observed | Earlier campaign observed Create configuration/prefill. Generate and Deploy remain separate operations. |
| 16 | Generate, Deploy and Update as separate modes | PARTIAL | Generate succeeded and deployment was accepted. Update was not separately proven. |
| 17 | Local project deletion without deleting remote Worker | NOT RUN | Needs a disposable local project and explicit local-only confirmation. |
| 18 | Test Lab start, isolation and cleanup | NOT RUN | Needs an eligible disposable Worker, isolated Preview and verified cleanup. |

## C. Workflow, errors and QA

| # | Acceptance check | Status | Evidence / remaining work |
|---:|---|---|---|
| 19 | Sequential actions, result propagation and maximum five steps | BLOCKED in the previous manual run | Provider timeout and `invalid_action_proposal` after a successful action blocked the previous campaign. Release J adds automated continuation/retry and step-accounting regression tests; repeat manually after the updated build is installed. |
| 20 | Cancellation, known errors and unknown outcomes | NOT RUN as a complete manual check | A historical unknown outcome exists, but the complete cancellation/error/unknown matrix was not exercised manually. |
| 21 | QA traces for all 18 canonical scenarios | NOT RUN manually | Automated contract, handler and simulation suites passed. Three archived production live-run summaries recorded 0/18, 1/18 and 6/18 passes, but contain aggregate counts rather than per-scenario prompts/responses/action traces. Review fresh live reasoning traces, unexpected actions and final replies separately. |
| 22 | Examples import, persistence, retrieval and relevance | PARTIAL | Original and Spanish libraries validated 90/90. Actual import, persistence, retrieval and measured relevance in the live project were not confirmed. |

## D. Provider reliability and intelligence evaluation

| # | Acceptance check | Status | Evidence / remaining work |
|---:|---|---|---|
| 23 | Primary/fallback behavior and independent credentials | NOT RUN live | The observed deployed health response had fallback disabled and no fallback credential configured. Source tests do not prove the live configured path. |
| 24 | Controlled zero-vs-three Examples experiment | NOT RUN live | A quota-free plan exists, but no measured live result was recorded. |

## Release J regression evidence — not manual acceptance

Release J adds deterministic coverage for:

- Successful action followed by provider timeout, then continuation-only retry with the exact same action result/workflow ID and no repeated host action.
- Invalid continuation proposal, one bounded repair attempt, exact validation details and no execution of the malformed proposal.
- Correct step numbering after resuming a failed continuation.
- Ordered fallback editor validation, per-tier provider prechecks, unchanged credential preservation, temporary secret handling and missing-tier refusal.
- Per-attempt telemetry and secret-redaction boundaries.

See [Release J validation](../../releases/VALIDATION_J.md). These results do not change the manual statuses above until the new source is installed and the behaviors are observed in Studio.

## Safety and next acceptance gate

- No Release J deployment or remote Cloudflare mutation was performed.
- Do not retry `falco-load-test` load blindly. First inspect local inventory and confirm the exact account/project state.
- Repeat the previously blocked Copilot continuation and load/inspect flows on the updated Studio build, with DevTools Network and Raw diagnostics available.
- Run browser E2E and native Windows launcher tests in a Windows environment with Playwright/Chromium installed.
- Run live provider fallback and the Examples experiment only with explicit provider-key, budget and target authorization.
