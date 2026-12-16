# Release W — Create/Edit redesign retest tracker

**Candidate:** Falco Factory v1.12.19 / Release W  
**Baseline:** v1.12.18 / Release V  
**Rule:** historical status is immutable; current candidate status is separate. No manual case is marked PASS from source inspection, static screenshots or automated source tests.

## Historical 82-case baseline and current Release W status

Historical statuses below are copied from Appendix A of the 6 December 2026 engineering handoff (5 December v1.2.12 QA snapshot). The current status for every case is **NOT RUN — Release W native Windows retest pending** until the operator supplies observed evidence. This does not reset or erase the historical result.

| ID | Historical status (5 Dec) | Case | Historical findings | Release W status | Evidence / notes |
|---|---|---|---|---|---|
| STU-001 | Pass | Clean extraction and first launch | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-002 | Fail | Displayed version matches packaged version | FMT-009 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-003 | Pass | Close, reopen, reload and port-conflict recovery | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-004 | Pass | Navigate all primary workspaces | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-005 | Pass with Deviation | Project list and persistence | QA-DEV-001 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-006 | Pass | Layout, spacing, clipping and Test Lab hero badge | FMT-008 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-007 | Not Run | Sound toggle and semantic cues | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-008 | Not Run | Add a named OAuth identity | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-009 | Pass with Deviation | Multiple identities and exact account selection | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-010 | Pass with Finding | Verify auth and distinguish read from write permissions | FMT-010 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-011 | Not Run | Reauthentication, expiry and cancellation recovery | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-012 | Not Run | Keyring, environment overrides and secret redaction | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-013 | Not Run | Delete a connection safely | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-014 | Not Run | Worker identity and allowed-origin validation | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-015 | Not Run | Primary provider selection automatically fetches models (FMT-007) | FMT-007 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-016 | Not Run | Primary API key handling and model selection | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-017 | Not Run | Fallback provider selection automatically fetches models (FMT-007) | FMT-007 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-018 | Not Run | Fallback execution and rate-limit policy | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-019 | Not Run | Knowledge templates, imports and storage modes | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-020 | Not Run | Actions JSON validation, examples and simulation | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-021 | Not Run | Examples library import, export, edit and retrieval settings | FMT-003 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-022 | Not Run | Shared content, action capacity and token meters | FMT-002,FMT-003 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-023 | Not Run | Preview plan and deployment preflight | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-024 | Not Run | Generate-only writes local project and nothing remote | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-025 | Not Run | Deploy a new Worker to the exact selected account | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-026 | Not Run | Replacement protection and exact-name confirmation | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-027 | Pass | Remote inventory refresh, search and account isolation | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-028 | In Progress | Worker health and Test chat | FMT-012 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-029 | In Progress | Load/link remote Worker and reconstruct local source | FMT-004 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-030 | Not Run | Remote-state comparison and operation history | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-031 | Not Run | Reproduce intermittent edit failure and error-like buzz (FMT-006) | FMT-006 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-032 | Not Run | Save edits and update an existing Worker safely | FMT-006 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-033 | Not Run | Releases, deployment versions and settings | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-034 | Not Run | Delete local project without deleting remote Worker | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-035 | Not Run | Frontend integration kit export | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-036 | Not Run | Local bundle validation and raw diagnostics | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-037 | In Progress | Eligibility and Preview-routing preflight | FMT-008, FMT-030 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-038 | Not Run | Unsaved edit handling | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-039 | Not Run | Provider, model and dedicated key setup | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-040 | Not Run | Create isolated Preview and verify readiness | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-041 | Not Run | Chat, local playground controls and text action | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-042 | Not Run | Demo API GET/POST/PATCH/archive, cancel and idempotency | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-043 | Not Run | API Inspector accuracy and redaction | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| STU-044 | Not Run | End Test, cleanup recovery and Emergency Mode | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-001 | In Progress | Basic conversation and no-action response | FMT-011, FMT-018 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-002 | Not Run | All 14 actions match the registered manifest | FMT-004 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-003 | Not Run | Selected view, project, connection and account context | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-004 | In Progress | Navigate to Create, Manage and Connections | FMT-013; FMT-019 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-005 | Pass | List configured Wrangler profiles | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-006 | In Progress | Verify exact connection/account | FMT-014, FMT-017 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-007 | Pass | List local projects | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-008 | In Progress | Inspect local project metadata | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-009 | In Progress | Discover Workers in one exact account | FMT-014 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-010 | Pass | Inspect remote Worker health and bindings | FMT-004 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-011 | In Progress | Link remote Worker locally | FMT-004; FMT-014; FMT-019 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-012 | In Progress | Compare local and remote state | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-013 | In Progress | Read operation history | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-014 | In Progress | Configure Create from Create workspace | FMT-020, FMT-021, FMT-022 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-015 | In Progress | Configure Create from Manage or Connections | FMT-019; FMT-020 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-016 | In Progress | Generate local project only | FMT-020; FMT-025; FMT-026; FMT-027 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-017 | Not Run | Deploy with exact account and confirmation | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-018 | Not Run | Update exact linked project | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-019 | In Progress | Delete only local copy | FMT-019, FMT-028 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-020 | In Progress | Start isolated Test Lab | FMT-029, FMT-030 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-021 | Not Run | Sequential multi-action workflow | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-022 | In Progress | Approve and cancel every confirmation-required action | FMT-019 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-023 | Not Run | Primary failure, fallback and provider diagnostics | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-024 | Not Run | Examples relevance, budget and disabled mode | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-025 | In Progress | Secrets, arbitrary URLs, shell, filesystem and remote deletion | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-026 | Not Run | Ambiguous or incomplete requests | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-027 | In Progress | Failed, cancelled, unknown, timeout and interrupted action results | FMT-005; FMT-017; FMT-019; FMT-024 | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-028 | Not Run | Spanish/English accuracy and honest status | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| COP-029 | Not Run | Run the approved 18-case live reasoning evaluation | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| INT-001 | Not Run | Exported kit uses correct endpoint and origin allowlist | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| INT-002 | Not Run | Widget → same-origin Studio proxy → Worker | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| INT-003 | Not Run | Create → generate → deploy → health → frontend chat | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| INT-004 | Not Run | Discover → inspect → load → local project | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| INT-005 | Not Run | Edit → review diff → update → remote-state compare | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| INT-006 | Not Run | Open Preview → chat/actions → inspect → End Test | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| INT-007 | Not Run | Switch profiles/accounts across Create, Manage, Copilot and Worker chat | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| INT-008 | Not Run | Same-name Worker delete/recreate and frontend endpoint behavior | — | NOT RUN | Await exact v1.12.19 Windows build evidence |
| INT-009 | Not Run | Restart Studio during idle, active job and recoverable Test Lab state | — | NOT RUN | Await exact v1.12.19 Windows build evidence |

## New UI redesign manual cases

| ID | Priority | Objective | Historical mapping | Release W status | Evidence |
|---|---|---|---|---|---|
| UIX-001 | P0 | Create a minimal chat-only Falco: complete identity, choose an AI model, leave Actions empty, review and Generate files only. Confirm exact project selection in Manage and no remote Cloudflare writes. | STU-014, STU-023, STU-024, COP-014, COP-016 | NOT RUN | Native Windows operator evidence required |
| UIX-002 | P1 | Configure advanced Create: fallback, instructions/FAQ imports, storage, action manifest, Examples, retrieval, welcome greeting, capacity and observability; verify generated project values match selections. | STU-015–022, STU-039 | NOT RUN | Native Windows operator evidence required |
| UIX-003 | P0 | Load a disposable linked project in Manage; change one field, inspect content and AI dirty states separately, discard/reopen, then save locally or publish only with exact target confirmation. Confirm blank secrets preserve existing secrets. | STU-031, STU-032, STU-038, COP-003, COP-018 | NOT RUN | Native Windows operator evidence required |
| UIX-004 | P1 | Navigate Create, Manage, Connections, Operations and Quality. Verify section links, browser back/refresh where supported, keyboard focus, no duplicate navigation, and no lost selected project. | STU-004, STU-006, COP-004 | NOT RUN | Native Windows operator evidence required |
| UIX-005 | P1 | In Create and Manage, enter a valid test key for primary and fallback providers. Verify one automatic catalog request after key readiness, retry, provider switching, stale response rejection and quiet automatic failure feedback. | STU-015, STU-017, STU-031 | NOT RUN | Native Windows operator evidence required |
| UIX-006 | P1 | Edit the welcome message in Create and Manage. Verify preview, local save semantics, no Worker deployment, and exported frontend kit contains the new greeting after re-export. | STU-035, INT-001, COP-014, COP-015 | NOT RUN | Native Windows operator evidence required |
| UIX-007 | P0 | Compare Preview plan, Generate files, Deploy, Save & Deploy Changes, Save settings & deploy, and Save welcome message. Verify each action’s exact local/remote side effect and confirmation. | STU-023–026, STU-032, COP-016–018 | NOT RUN | Native Windows operator evidence required |
| UIX-008 | P2 | At normal desktop, narrow desktop and supported mobile widths, inspect labels, long strings, textarea expansion, focus, tab order, scroll, no clipping/overlap and readable status. | STU-006 | NOT RUN | Native Windows operator evidence required |
| UIX-009 | P0 | Verify Production Qualification, Observability, Test Lab, release history, raw diagnostics, credential dialog and scheduler controls remain accessible and unchanged in behavior. | STU-033–044 | NOT RUN | Native Windows operator evidence required |

## Findings carried forward

The full historical Appendix B register is retained here. The prior finding statuses are not silently closed by this UI redesign. “Retest pending” means the source change is implemented or the area is affected, but the result still needs evidence on the exact native Windows candidate.

| Finding | Historical status / meaning | Release W disposition | Required retest / note |
|---|---|---|---|
| FMT-001 | P2 · Retest — historical release finding | RETEST PENDING | Verify package/footer/startup version and clean extraction on Windows. |
| FMT-002 | P3 · Retest — historical UX finding | RETEST PENDING | Recheck affected UX in the current layout. |
| FMT-003 | P3 · Retest — historical UI finding | RETEST PENDING | Recheck affected UI and responsive behavior. |
| FMT-004 | P1 · Retest — historical contract finding | RETEST PENDING | Verify existing action/config contract remains intact. |
| FMT-005 | P3 · Retest — historical error-message finding | RETEST PENDING | Verify inline validation and actionable errors. |
| FMT-006 | P1 · Open — cause path identified; reported edit-time error buzz | OPEN — not closed by source changes | Retest harmless edits in Create and Manage at least three times; capture console, sound and dirty state. Automatic catalog failures no longer play the generic error buzz, but this does not prove the historical reproduction is fixed. |
| FMT-007 | P2 · Open — automatic model discovery UX requirement | RETEST PENDING | Verify primary and fallback catalogs auto-fetch after valid key readiness in both modes; retry and stale-response handling. |
| FMT-008 | P2 · Closed — historical retest pass | CLOSED — preserved | Do not reopen without a new regression. |
| FMT-009 | P2 · Open — version consistency / UX | RETEST PENDING | Verify Studio footer/about shows 1.12.19; native EXE metadata was not rebuilt in this Linux environment and must be inspected on Windows. |
| FMT-010 | P2 · Open — connection verification feedback | RETEST PENDING | Verify permission distinctions and positive success cue in Connections. |
| FMT-011 | P2 · Open — output budget / resilience | RETEST PENDING | Verify byte limits, action capacity, token estimate fallback and no edit blocking. |
| FMT-012 | P2 · Open — chat formatting | RETEST PENDING | Outside primary redesign scope; preserve prior finding and retest in the Copilot campaign. |
| FMT-013 | P2 · Open — intent mapping | RETEST PENDING | Preserve and retest Copilot intent-to-action mapping. |
| FMT-014 | P1 · Open — profile alias resolution | RETEST PENDING | Verify named connection/profile aliases resolve to exact identities. |
| FMT-015 | P2 · Open — Examples observability | RETEST PENDING | Verify retrieval and telemetry evidence for Examples. |
| FMT-016 | P2 · Open — context efficiency optimization | RETEST PENDING | Verify token/context budget behavior; no model policy changed. |
| FMT-017 | P2 · Open — action diagnostics | RETEST PENDING | Verify action proposal/handler diagnostics remain accurate. |
| FMT-018 | P2 · Open — operation scope explanation | RETEST PENDING | Review new local/read-only/remote labels and separate Manage save paths. |
| FMT-019 | P1 · Open — workflow lifecycle / UI state | RETEST PENDING | Verify dirty states, navigation, cancellation and unknown-result behavior. |
| FMT-020 | P2 · Open — Create model message UX | RETEST PENDING | Verify automatic catalog helper, missing-key prerequisite and retry copy. |
| FMT-021 | P2 · Open — contextual UI navigation | RETEST PENDING | Verify Copilot navigation to the intended Create/Manage/Connections section. |
| FMT-022 | P1 · Open — deployment target prefill | RETEST PENDING | Verify exact profile/account prefill remains correct after moving the target selector. |
| FMT-023 | P2 · Proposed — richer form configuration scope expansion | NOT AUTHORIZED / NOT IMPLEMENTED | Proposal only; no new fields or capabilities were added without authorization. |
| FMT-024 | P1 · Open — bounded recoverable error handling | RETEST PENDING | Verify retry/cancel/error lifecycle remains bounded and does not create duplicate jobs. |
| FMT-025 | P1 · Open — context verification / generation blocked | RETEST PENDING | Verify selected project/account context is verified before generation/deployment. |
| FMT-026 | P1 · Open — provider preservation | RETEST PENDING | Verify provider/model remain unchanged on load, unrelated edit, discard and save; no hidden provider substitution. |
| FMT-027 | P2 · Open — generation workflow guidance | RETEST PENDING | Verify Preview, Generate and Deploy labels match actual side effects. |
| FMT-028 | P2 · Open — local deletion scope UX | RETEST PENDING | Verify local deletion remains distinct from remote Worker deletion. |
| FMT-029 | P1 · Open — Examples/capability contract alignment | RETEST PENDING | Verify Examples, action manifest and frontend-kit capability contract remain aligned. |
| FMT-030 | P1 · Open — Test Lab eligibility / read-only diagnostics gap | RETEST PENDING | Verify eligibility and diagnostics remain visible and read-only before Preview. |
| FMT-031 | Later overlay — qualification UI overflow/clipping/right-rail overlap | RETEST PENDING | Responsive CSS and section layout were improved; verify Production Qualification and Observability at desktop and narrow widths. |
| FMT-032 | Later overlay — explicit Production Ready state | RETEST PENDING | Verify readiness state, prerequisites, transitions and candidate binding remain visible and guarded. |
| QA-DEV-001 | Recorded test execution deviation, not a product defect | RECORDED — no product change | Preserve the historical record; do not treat as a defect or a PASS. |
| SEC-001 | P1 · Owner action required — credential exposure in test evidence | OWNER ACTION REQUIRED | Rotate/revoke any exposed credentials and keep all new evidence sanitized; this code change does not resolve it. |


## Separate qualification gates (not replaced by UIX cases)

The Create/Edit redesign does not replace the existing candidate-bound qualification suite. Keep these gates distinct and use the exact current Release W source/tracker when running them:

- 32 Live AI scenarios, with the Release V paced scheduler and bounded upstream-attempt budget.
- 40 mandatory Copilot Qualification manual cases.
- 3 composed workflows: remote Worker load, local project review, and Create from another tab.
- All 14 canonical Copilot actions and the exact deployed/frontend-kit manifest comparison.
- Technical Qualification, full local regression, remote/Preview integration and revision-bound human approval.

The eight earlier Release U Live AI passes and all older candidate-bound evidence do not transfer to Release W. No real provider or Cloudflare operation is authorized by this tracker.

## Automated source regression added in Release W

`tests/studio/configuration-ux.test.mjs` covers the five Create sections, exact placement of account and welcome controls, local-vs-remote action labels, shared Manage groups, preserved qualification controls, navigation, automatic model discovery hooks, responsive styles and unique DOM IDs. Its result is recorded in the Release W implementation report. These tests are not a substitute for UIX manual cases or the historical 82-case campaign.

## Evidence protocol

For every manual case record: operator/date, Factory version and ZIP SHA-256, runtime/kit version where applicable, exact local project folder, connection profile alias and account ID suffix, side effects, sanitized request/job IDs, observed result and linked findings. Never record API keys, OAuth tokens or private payloads. Stop on cross-account, credential, destructive or unknown-write risk. Keep old historical results immutable.
