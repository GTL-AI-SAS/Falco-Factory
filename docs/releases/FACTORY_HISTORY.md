## v1.13.0 — Release BA: Falco Studio becomes Samy Studio

- New name, identity and opening film; Falcos are blue and Foxes are orange.
- Create offers Falco or Fox. Only the Worker-name prefix differs.
- Refuses to delete a `fox-*` Worker that this Studio has not loaded.

See [Release BA](RELEASE_1.13.0.md).

## v1.12.48 — Release AZ: long workflow goals keep every step

- Worker runtime 1.16.1 rejoins an original request that the client split into several history items. Previously only the last fragment was used to choose the next action.
- Fixes the repeated `action_not_selected` failure in `UC-REMOTE-WORKER-LOAD-FLOW`, step 2.
- New Studio Copilot requests can use all 16 actions instead of a keyword-matched subset. Requests that must not act still receive none.
- Client Falcos can use their own actions in any language, and a greeting no longer hides relevant Knowledge.
- Adds a read-only **Download logs** button for each Cloudflare Worker, with one encrypted log token saved per account.
- The Manage Worker list follows the connection and account of the loaded Falco.
- Recognizes exact Worker runtime 1.16.0 source for upgrade and remote recovery.
- Worker runtime 1.16.2 sends Gemini an exact response schema and asks once more after a malformed reply, then uses the fallback. One unusable reply no longer stops a Live AI run.
- Studio Copilot configuration 1.3.0: new `studio.project.open`, remembered verified connection, clearer action errors, revised Instructions, Knowledge and Tests.
- Qualification gates run in any order. A rerun of failed scenarios can pass the Live AI gate with three consecutive passes each.
- Manual checks are 14 single-action prompts; the Manual Showcase was removed.
- Removes Knowledge starter, Measure with provider, Compare Copilot intelligence and the unused files of `falco_configuration/`.

See [Release AZ](RELEASE_1.12.48.md).

## v1.12.47 — Release AY: Live AI model-failure recovery

- Distinguishes model-completion/action-schema failures from provider transport and availability failures. A malformed or invalid model proposal now consumes scenario-quality retries and cannot interrupt the entire 36-scenario qualification run.
- Preserves original error source and structured provider diagnostics through the chat scheduler instead of replacing them with a generic provider error.
- Adds safe action-schema reason, validation issue/parameter names, schema-repair metadata and request-kind accounting to the Live QA event stream; raw prompt/output values and credentials remain excluded.
- Adds redacted action traces and provider-attempt details to interrupted/failed scenario events so the exact failed workflow step can be diagnosed.
- Keeps one bounded whole-chat retry after Worker schema repair/fallback; does not increase provider retry counts or weaken scenario assertions.
- Fixes are Factory-only; Worker runtime remains 1.16.0 and no Cloudflare resource is changed.

See [Release AY](RELEASE_1.12.47.md).

## v1.12.46 — Release AX: robust remote Examples recovery

- Recovers exact Examples literals from compact/bundled Worker modules even when declarations share a line with other generated statements.
- Uses embedded source-map `sourcesContent` only as a fallback for context fields absent from the authoritative deployed module, avoiding stale source-map content overriding current deployed values.
- Preserves checksum verification and never evaluates downloaded Worker code.
- Adds regression coverage for one-line bundles, source-map fallback and a full remote refresh round-trip.
- Factory-only recovery fix; Worker runtime remains 1.16.0 and no Cloudflare resource is changed.

See [Release AX](RELEASE_1.12.46.md).

## v1.12.45 — Release AW: Live AI retry and recovery reliability

- Adds one bounded whole-chat retry when the Worker exhausts its schema-repair/fallback path with `provider_invalid_response`; this is separate from scenario-quality retries.
- Keeps two bounded retries for transient provider transport failures and normalizes thrown scheduler/provider errors for recovery.
- Adds a distinct timeline event for invalid model-response retries.
- Clarifies that v1.12.43 checkpoints cannot be resumed after the v1.12.44 candidate/suite change; the operator must re-import the formal suite and rerun Technical before a fresh Live run.
- Removes three duplicate root-level legacy documents/snapshots that were incorrectly retained in the v1.12.44 archive.

See [Release AW](RELEASE_1.12.45.md).

## v1.12.44 — Release AV: separate Manual Showcase and qualification repair

- Separates ten single-prompt, one-action demonstrations into `MANUAL_SHOWCASE.json` and a dedicated Studio panel; copying prompts does not send them or count as qualification evidence.
- Restores the importable qualification suite to 36 Live AI scenarios, three workflows and eight manual acceptance checks without weakening capability coverage.
- Fixes Windows case-sensitive repository-layout assertions and removes a duplicate legacy archive root.
- Factory-only update; Worker runtime remains 1.16.0 and no Cloudflare resource is changed.

See [Release AV](RELEASE_1.12.44.md).

# Falco Factory release history

## v1.12.42 — Release AT: Studio boot dependency fix

- Serves the new `context-retrieval.mjs` module through the local Studio UI allowlist.
- Fixes the browser module graph: `app.js` imports `examples.mjs`, which now imports `context-retrieval.mjs`; the missing route previously returned 404 and prevented the application module from executing.
- Adds a regression test that traverses every static import reachable from `/app.js` and verifies that each browser module resolves.
- Restores intro playback and the Skip Intro click handler by allowing Studio initialization to complete.
- Factory version only; Worker runtime remains 1.15.0. No Cloudflare Worker or deployed resource is changed.

See [Release AT](RELEASE_1.12.42.md).

## v1.12.41 — Release AS: deterministic prompt-context optimization

- Adds conservative Markdown section retrieval for Instructions and Knowledge, with mandatory policy always present and full-source fallback for broad or low-confidence queries.
- Keeps the full action directory available while supplying only intent-selected full schemas; completed successful actions are excluded from later workflow steps.
- Adds request-level provider usage accounting and numeric prompt-section diagnostics without recording raw prompts or Knowledge content.
- Updates the generated Worker runtime to 1.15.0 and adds an exact-fingerprint, backup-protected migration profile for Factory 1.12.40 projects.

See [Release AS](RELEASE_1.12.41.md), [context optimization architecture](../architecture/CONTEXT_OPTIMIZATION.md) and the [Copilot](TOKEN_OPTIMIZATION_BENCHMARK_COPILOT_1.12.41.md) / [Falco Configuration](TOKEN_OPTIMIZATION_BENCHMARK_FALCO_CONFIGURATION_1.12.41.md) benchmark reports.

## v1.12.40 — Release AR: safe remote project recovery

- Reconstructs Factory-generated Knowledge and Examples modules before verifying the full deployed source fingerprint.
- Recognizes only the exact historical Factory 1.12.31 provider-source fingerprint; unknown/custom source remains blocked.
- Preserves local-only recovery, explicit source-upgrade warnings and no-deploy behavior.

See [Release AR](RELEASE_1.12.40.md).

## v1.12.39 — Release AQ: expandable manual acceptance guidance

- Keeps the eight manual acceptance checks as independent pass checkboxes while allowing their operator instructions and pass criteria to expand separately.
- Does not change the imported qualification suite or Worker runtime.

See [Release AQ](RELEASE_1.12.39.md).

## v1.12.38 — Release AP: Founder-first qualification UI

- Replaces the detailed manual-entry form with eight core checkbox-only acceptance checks.
- Presents Technical, Live AI, Manual and Human Approval as four ordered production gates.
- Standardizes import controls across Instructions, Knowledge, Actions and Examples.
- Reimporting a manual-only suite revision preserves valid Technical/Live evidence when the candidate, workflows and live scenarios are unchanged; manual records reset.

See [Release AP](RELEASE_1.12.38.md) and its [implementation report](IMPLEMENTATION_REPORT_1.12.38.md).

## v1.12.37 — Release AO: Live resume browser regression harness fix

- Fixes the browser test's execution contract: the shared Live resume scenario is now an actual serializable async function rather than a string containing an arrow-function expression.
- Playwright now executes the scenario with `page.evaluate(liveResumeBrowserScenario)`, instead of evaluating the arrow function and serializing the function object as `undefined`.
- Adds an independent Node regression assertion that the scenario export remains a function, preventing recurrence even when Playwright is unavailable in the local environment.
- The previous browser failure did not demonstrate a defect in the authorization dialog: its expected `{ passed: true, submittedRequests: 2 }` result was absent because the scenario body had never run.
- No production UI logic, credential handling, resume semantics, provider behavior, qualification assertions, Worker runtime, Copilot configuration or Cloudflare resources changed.

See [Release AO](RELEASE_1.12.37.md) and its [implementation report](IMPLEMENTATION_REPORT_1.12.37.md).

## v1.12.36 — Release AN: value-free exact-parameter mismatch diagnostics

- Adds per-alternative mismatch details to failed `paramsAnyOf` and exact parameter comparisons: missing fields, unexpected fields, value-mismatched fields and type-mismatched fields.
- Carries only validated field names through Live AI trace normalization; expected and actual values remain redacted and are never persisted in the mismatch summary.
- Displays the comparison in the Live AI scenario detail and event timeline so operators can distinguish a wrong `authProfile`, wrong `accountId`, omitted field or extra field without exposing values.
- Keeps `isDeepStrictEqual` exact matching, action schemas, action order, confirmation requirements, statuses, OR semantics and safety assertions unchanged.
- No `TESTS.json`, Copilot action manifest, Worker instructions, runtime, Cloudflare connection, deployed Worker or remote resource changes.

See [Release AN](RELEASE_1.12.36.md), its [implementation report](IMPLEMENTATION_REPORT_1.12.36.md) and the [alternative assertion authoring guide](../qa/ALTERNATIVE_ASSERTIONS.md).

## v1.12.34 — Release AL: explicit OR semantics for qualification assertions

- Adds exact `paramsAnyOf` alternatives to imported Live AI steps and canonical QA workflow steps.
- Adds additive scenario-level `anyOf` reply assertion groups; mandatory action, status and safety checks remain outside OR branches.
- Validates all alternatives against the action contract and records matched alternative indices in sanitized diagnostics.
- Updates the remote Worker-load case to accept account-only verification or the same account plus its selected auth profile.
- Extends candidate fingerprints to cover the modified QA engine, schemas, canonical use cases and fixtures.

See [Release AL](RELEASE_1.12.34.md), its [implementation report](IMPLEMENTATION_REPORT_1.12.34.md) and the [alternative assertion authoring guide](../qa/ALTERNATIVE_ASSERTIONS.md).

## v1.12.33 — Release AK: safe migration of the 1.12.31 Copilot runtime

- Adds the exact Factory 1.12.31 `src/providers/orchestrator.mjs` and `src/providers/shared.mjs` hashes to the file-specific runtime migration allowlist.
- Requires the two fingerprints to appear together in the reviewed 1.12.31 profile for the local-only Copilot repair; mixed, customized or unknown sources remain rejected.
- Updates `falco:runtime:repair-local` to support both the legacy three-file pre-quota profile and the exact two-file 1.12.31 profile.
- Adds an integration regression that migrates a 1.12.31 fixture, verifies its recovery backup, refreshes `.falco-runtime.json` and passes strict `verifyKnownRuntime()`.
- Improves the Manage runtime-status diagnostic while keeping the Technical Gate strict and the local repair free of Cloudflare/deployment code.

See [Release AK](RELEASE_1.12.33.md), its [implementation report](IMPLEMENTATION_REPORT_1.12.33.md) and the [local-only repair guide](../guides/LOCAL_RUNTIME_REPAIR_1.12.33.md).

## v1.12.32 — Release AJ: Live AI qualification reliability and resume fixes

- Gives the local Live AI qualification harness 30 seconds for the primary provider, 15 seconds per fallback tier and 90 seconds for the complete provider chain; deployed Worker defaults remain unchanged.
- Moves fallback pacing outside the provider-attempt timeout and gives the local Worker chat request a matching 95-second outer watchdog.
- Reduces default scenario cooldown from 60 to 5 seconds and turn delay from 3 to 1 second while preserving serial provider HTTP requests and explicit quota handling.
- Adds up to two bounded retries for transient provider timeouts, upstream-unavailable responses and transport failures; every retry consumes the explicit provider request cap.
- Captures allowlisted transport codes such as ECONNRESET and EAI_AGAIN in the sanitized provider timeline.
- Allows checkpoint resume when no secure DPAPI credential profile was saved; the operator can re-enter the same provider credentials.
- Explains that completed runs have nothing left to resume, and preserves interrupted 1.12.31 checkpoints through a narrowly pinned compatibility manifest.

See [Release AJ](RELEASE_1.12.32.md) and its [implementation report](IMPLEMENTATION_REPORT_1.12.32.md).

## v1.12.31 — Release AI: bounded Windows DPAPI subprocess lifecycle and qualification timeout fix

- Pipes and drains PowerShell stderr instead of configuring it as ignored and then dereferencing a null stream.
- Closes PowerShell stdin after writing the Base64 payload so `ReadToEnd()` receives EOF.
- Adds a 15-second subprocess timeout, child termination, bounded stdout and strict Base64 validation.
- Adds cross-platform tests for EOF delivery, stderr piping, timeout cleanup, oversized output and spawn errors.
- Does not relax the Technical Gate or full-regression timeout thresholds.

See [Release AI](RELEASE_1.12.31.md) and its [implementation report](IMPLEMENTATION_REPORT_1.12.31.md).

## v1.12.30 — Release AH: Windows DPAPI resume credential fix and zero-skip Technical Gate coverage

- Awaits DPAPI encryption/decryption subprocess results before consuming their output, fixing the asynchronous credential-vault bug in Release AG.
- Adds a real Windows current-user DPAPI round-trip regression test and plaintext-exclusion checks.
- Keeps a non-Windows fail-closed test; platform-specific test registration produces no skipped tests.
- Preserves the Technical Gate's strict zero-skipped-tests policy.

See [Release AH](RELEASE_1.12.30.md) and its [implementation report](IMPLEMENTATION_REPORT_1.12.30.md).

## v1.12.20 — Release X: Exact legacy runtime compatibility hotfix

- Adds three exact, file-specific SHA-256 fingerprints for the pre-quota-classification runtime modules observed in the v1.12.9-generated `falco-studio-copilot` candidate.
- Allows the backup-protected runtime planner to recognize those exact older modules and upgrade them to the current canonical v1.14.0 templates; unknown/custom fingerprints remain rejected.
- Technical Qualification now identifies the exact runtime file that differs from the canonical template.
- No Worker action contract, Cloudflare account, deployed Worker, credential, or production approval policy changed. The existing Manage → Upgrade runtime action still deploys after local mutation; local-only repair is documented separately.

See [Release X](RELEASE_1.12.20.md).

## v1.12.19 — Release W: Guided Create/Edit configuration redesign

- Reorganizes Create into five guided areas: Identity & target; AI & reliability; Agent behavior & knowledge; Actions & client experience; Review & next step.
- Moves the exact deployment account into the identity step and makes local generation, read-only preview and remote deployment visibly distinct.
- Adds a compact live context strip for Worker identity, selected model, Cloudflare target and build readiness.
- Groups capacity/token meters with behavior and knowledge, and groups the frontend welcome message plus preview with Actions & client experience.
- Reorganizes Manage into the same configuration vocabulary without removing existing controls, qualification panels, Test Lab, release history or observability.
- Adds separate Manage dirty indicators for content/CORS changes and AI/reliability settings, preserving their distinct save/publish paths.
- Makes automatic provider model discovery explicit in Create and Manage; automatic fetch failures report inline without playing the generic error buzz for routine typing. Manual retry remains available.
- Adds responsive layout rules for narrow screens, section anchors, clearer helper copy and preview affordances.
- No Worker runtime, generated schema, Copilot action contract, Cloudflare account, deployed Worker, production policy or credential persistence behavior changed.

See [Release W](RELEASE_1.12.19.md), the [field inventory](../qa/CREATE_EDIT_FIELD_INVENTORY_v1.12.19.md), and the [retest tracker](../qa/CREATE_EDIT_UI_TRACKER_v1.12.19.md).

## v1.12.18 — Release V: Paced, retryable and resumable Live AI Qualification

- Adds a serialized provider request scheduler with one in-flight provider request at a time and a configurable global/per-provider minimum interval (60 seconds by default; 15–600 seconds supported).
- Applies pacing to every actual provider HTTP attempt, including primary calls, fallback attempts, fallback probes and retries; the hard request cap counts every attempt.
- Retries transient HTTP 429 provider rate limits using the provider's `Retry-After` hint (delta seconds or HTTP-date) and bounded exponential backoff, with up to five retries.
- Preserves provider-specific cooldowns across fallback and interrupted runs; known daily, monthly and exhausted quota classifications stop automatic retries rather than waiting pointlessly.
- Adds durable, secret-free Live AI checkpoints containing only candidate/suite/config fingerprints, passing scenario summaries, request accounting and pacing state. Resume is refused when any fingerprint or checkpoint invariant differs.
- Adds Studio progress visibility plus pause, resume and cancel controls. Cancellation is observed during waits and in-flight requests; completed passing scenarios remain resumable.
- Adds regression coverage for serial scheduling, global/per-provider pacing, retry-after, exponential backoff, quota stops, hard request caps, provider cooldown persistence, restored checkpoints and the real local fallback request path.
- Fixes a scheduler progress-scope bug that previously referenced an undefined provider variable during waits.
- No production Worker runtime, Copilot action contract, Cloudflare account, deployed Worker, or remote secret was changed.

See [Release V](RELEASE_1.12.18.md).

## v1.12.17 — Release U: Secure in-Studio credentials for Live AI Qualification

- Adds a local credential-status endpoint that reveals only whether the selected primary and configured fallback keys are available.
- Adds a Studio dialog for missing primary/fallback keys, exact Worker-name confirmation, bounded request cap and explicit real-provider authorization.
- Reuses existing local process credentials when the user leaves a configured field blank; supports one-run overrides without persistence.
- Replaces inherited live-test process environment with an OS allowlist plus only the selected primary/fallback provider credentials.
- Redacts exact credential values from captured output, clears request/UI credential references and scrubs the parent child-environment object after completion.
- Adds regression coverage for legacy and ordered fallback bindings, missing/invalid key preflight, environment isolation, secret redaction and no persistence.
- No Worker runtime, Copilot action manifest, Cloudflare account, deployed Worker or remote secret changed.

See [Release U](RELEASE_1.12.17.md).

## v1.12.16 — Release T: Windows-safe ESM preload for mocked live qualification

- Fixes the Release A mocked live-runner regression test on Windows by passing the `--import` preload as a canonical `file://` URL instead of a raw `C:\...` filesystem path.
- Keeps the `--test` suite entry as a native filesystem path, preserving Node's test-runner argument semantics.
- Adds an assertion that the preload specifier is a file URL before launching the child process.
- No production runtime, Worker, provider, Cloudflare resource, or Copilot behavior changed.

See [Release T](RELEASE_1.12.16.md).

## v1.12.15 — Release S: Cross-platform regression reliability and failure-first QA output

- Uses ephemeral ports in diagnostics integration tests so concurrent test processes do not contend for Studio's default port.
- Converts test module file URLs with `fileURLToPath`, avoiding duplicated Windows drive prefixes during remote-recovery fingerprint checks.
- Ensures live QA trace directories exist and makes the deterministic child-process test diagnose missing/incomplete traces clearly.
- Shows TAP suite totals and failing tests only in Studio by default; saves the sanitized full TAP output locally and offers an explicit verbose view.
- No Worker runtime, Copilot action contract, provider configuration, Cloudflare account or deployed resource changed.

See [Release S](RELEASE_1.12.15.md).

## v1.12.14 — Release R: Browser E2E telemetry and cancellation contract fixes

- Browser E2E tests classify `POST /api/copilot/telemetry` as an explicitly allowed local diagnostic write, separate from operational writes.
- Browser tests verify telemetry is accepted, persisted locally, and contains no credentials.
- Create cancellation tests assert local cancellation, unchanged form state, no action-handler execution, and no AI continuation request.
- Expiry tests assert the expiry-specific UI and final result rather than the user-declined message.
- Runtime, provider adapters, Copilot Worker and the 14-action manifest remain unchanged.

See [Release R](RELEASE_1.12.14.md).

## v1.12.13 — Release Q: Browser E2E localization and workflow harness fixes

- Adds a stable `data-falco-confirmation` hook while preserving the localized accessible label.
- Makes the selected-account browser assertion accept the actual English or Spanish Studio context while still requiring the exact 32-character account ID.
- Updates Create browser tests to target the stable confirmation hook instead of hard-coding the English accessible name.
- Fixes the widget browser fixture's request-ID scope error.
- Aligns cancellation E2E with the fail-closed workflow contract: declined/expired confirmation is resolved locally, does not call the model again, and never invokes the action handler.
- Fixes the expiry scenario to wait beyond the widget's enforced 1,000 ms minimum confirmation timeout.
- Adds `FALCO_CHROMIUM` support to the widget browser fixture for environments with a managed/system Chromium binary.
- No Cloudflare calls, Worker deployments, or remote resource mutations.

See [Release Q](RELEASE_1.12.13.md).


## v1.12.11 — Release O: cross-platform Qualification and Studio test runner

- Makes the temporary provider-secret permission test platform-aware: POSIX systems assert restrictive mode bits; Windows verifies that the secret file is contained in the unique OS temporary directory, avoiding false failures from unsupported POSIX mode semantics.
- Adds TAP failure-name and assertion diagnostics to Technical Qualification results.
- Adds allowlisted in-Studio buttons for technical qualification, provider diagnostics, runtime diagnostics, full local regression, and explicitly authorized live AI qualification.
- Sanitizes and bounds displayed test output, persists local run reports, and blocks conflicting Studio mutations while a Qualification run is active.
- Does not deploy or mutate Cloudflare resources.

See [Release O](RELEASE_1.12.11.md).

## v1.12.10 — Release N: Qualification adapter and lifecycle UX

See [Release N](RELEASE_1.12.10.md).

---

## Earlier QA and discovery baseline — v1.12.2

Remote project rehydration, per-Falco discovery taxonomy, draft product specifications, prioritized implementation roadmaps, canonical Copilot action contracts, deterministic workflow QA and explicitly gated live evaluations.

**Baseline:** v1.10.0 Shared Storage Budget patch.

**Release G / v1.12.3:** in-app Studio diagnostics. Failed jobs retain bounded Wrangler stdout/stderr, exit code, command, working directory, stage, timestamp and runtime context. Manage also offers a no-deploy local bundle validation operation. Release Log exposes a token-protected Raw diagnostics viewer with copy/download actions; optional operation history stores the redacted diagnostic payload separately from its metadata timeline. Secrets are redacted and output is bounded. This improves diagnosis but does not itself fix a specific deployment failure; inspect the captured output to identify its root cause.


**Release F / v1.12.2:** remote-first local project rehydration. `Load Worker` now reconstructs a missing local Factory project from verified deployed configuration/content when no local or legacy source exists. It restores embedded/KV Knowledge, Actions, Examples, supported settings, secrets-presence metadata and the remote baseline; new deployments carry a non-secret runtime fingerprint. Cloudflare is read-only during load. Unknown/custom runtime or bindings fail closed; arbitrary custom code and secret values are not claimed as recoverable. See [RELEASE_F.md](RELEASE_F.md) and [remote project rehydration architecture](../architecture/REMOTE_PROJECT_RECOVERY.md).

**Release E:** controlled local Copilot experiments (0/1/3/5 examples), repeated paired comparisons, 18 additional held-out wording variations, strict shared evaluation assertions, per-request retrieval/provider/usage diagnostics, and a Test Lab experiment planner/report viewer. No production experiment override or deployment is required. See [RELEASE_E.md](RELEASE_E.md).

**Release D:** optional primary/fallback provider orchestration for Gemini, OpenAI and Anthropic. Uses a separate `FALLBACK_API_KEY` Worker secret, one transient-failure fallback attempt, a 20-second combined deadline, independent fallback credential preflight, and per-attempt diagnostics/usage accounting. See [RELEASE_D.md](RELEASE_D.md).

See [INSTALL.md](../../INSTALL.md) for installation instructions.

**Release C:** 90 curated Copilot demonstrations across 18 canonical use cases, offline library validation and full-library retrieval/lifecycle checks. See [RELEASE_C.md](RELEASE_C.md) and [copilot/EXAMPLES_README.md](../../copilot/EXAMPLES_README.md). Import explicitly into the existing Copilot; no automatic deployment.

**Release B:** independent optional Examples library, Create/Manage editing, versioned storage, action-contract validation, stage-aware retrieval, and shared provider context. See [RELEASE_B.md](RELEASE_B.md).

**Release A:** action lifecycle and complete live QA scenario reporting. See [RELEASE_A.md](RELEASE_A.md) for the architecture, validation, safe upgrade procedure and limitations.

## Falco Studio Copilot v2 — active embedded operator

- Targets the recreated `falco-studio-copilot` Worker. The previous deployment with this name was deleted before recreation; `v2` identifies only this repository integration/QA package revision. The previous QA package is archived for historical comparison. Embeds the assistant as a dark/mint floating widget with a left-sidebar shortcut.
- Uses the pinned 14-action v2 manifest from the supplied frontend-kit export and registers deterministic handlers for the existing Studio API.
- Routes browser chat through a same-origin, local-token-protected proxy to the fixed public Copilot Worker endpoint. The browser does not call the Worker directly, so Studio does not depend on adding its random local port to the Worker CORS allowlist.
- Keeps Wrangler credentials and provider API keys out of the assistant request. Provider keys are used only by existing local Studio operations.
- Requires confirmation for deployments, local project deletion, Worker loading, and Test Lab Preview creation. Remote Worker deletion and arbitrary HTTP/shell/filesystem actions are not exposed.

See [Falco Studio Copilot v2 integration](../copilot/FALCO_STUDIO_COPILOT.md) for architecture, handler mapping, safety boundaries and tests.



## v1.11.5 — Explicit production reasoning-evaluation opt-in

- Adds a separate `--allow-production` gate for the Copilot's 18-case live reasoning benchmark.
- Requires `--confirm-live`, exact Worker-name confirmation, typing `PRODUCTION`, and an interactive terminal.
- Restricts production evaluation to the `use-cases` suite and a hard maximum of 60 chat HTTP requests.
- Requires the production target endpoint to exactly match the canonical Worker endpoint and requires action protocol v3.
- Keeps action results synthetic: no Studio host handlers, Cloudflare mutations, deployments, deletions or Test Lab operations execute. Real model usage, Worker logs and rate-limit counters are still affected.
- Newly generated Falco packages remain staging/isolated-only by default.
- No Worker was deployed or modified as part of this release.

See [v1.11.5 release notes](RELEASE_NOTES_v1.11.5.md).

## v1.11.3 — Product scope and action-contract integrity

- Extends discovery schema to v2 with four record types: `user_journey`, `supporting_capability`, `cross_cutting_requirement` and `negative_scenario`.
- Adds product areas, P0–P3 priority recommendations, Copilot/UI-assisted/deferred/out-of-scope dispositions and explicit relationship metadata while preserving discovery IDs.
- Backfills Falco Studio Copilot's 56 discovery records into 47 user journeys, 3 supporting capabilities, 3 cross-cutting requirements and 3 negative scenarios.
- Adds Product Specification v1.0 (draft): 56/56 scope mappings, 10 top journeys, 12 implementation initiatives, product boundaries and pending human approval.
- Adds product-spec schema validation, discovery/gap fingerprints and `falco qa product`.
- Establishes `copilot/actions.manifest.js` as the single canonical action source. Generates `ACTIONS_MANIFEST.json` and `ACTIONS.json`; detects drift in tests and before packaging.
- Makes QA generation consume the canonical action source and refuse stale JSON snapshots.
- Extends every new Integration Kit export with the product-spec schema/template and mandatory discovery taxonomy/scope roadmap instructions.
- No proposed capability gaps were implemented; product scope remains pending human review. No Cloudflare Worker was deployed or modified.

See [Product Specification v1.0](../copilot/FALCO_STUDIO_COPILOT_PRODUCT_SPEC_v1.0.md), [Use-Case Discovery architecture](../qa/FALCO_USE_CASE_DISCOVERY.md), [Falco QA architecture](../qa/FALCO_QA.md) and [v1.11.3 release notes](RELEASE_NOTES_v1.11.3.md).

## v1.11.2 — Discovery-first integration kits

- Adds a dedicated read-only Use-Case Discovery Agent role to every exported Integration Kit. It runs before implementation, starts from user goals and product evidence, and is forbidden from modifying code or approving its own findings.
- Requires a human scope-review checkpoint before implementation. Discovery candidates are classified as `supported`, `proposed` or `unsupported`, with independent draft/approved/deferred/rejected review status.
- Adds per-Falco discovery artifacts: `discovery-catalog.json`, `capability-gaps.json` and `discovery-notes.md`, plus versioned JSON schemas.
- Distinguishes product discovery from executable QA use cases. The Integration Agent maps approved discovery IDs into canonical `UC-*` records; QA then generates tests from implemented workflows.
- Extends QA validation to check discovery identities, classifications, evidence, workflow action references, capability-gap references and human-review state.
- Backfills the existing `falco-studio-copilot` QA package with 18 traceable candidate goals. This is explicitly marked as a legacy backfill and remains pending human review; it is not represented as fresh stakeholder research.

See [Use-Case Discovery architecture](../qa/FALCO_USE_CASE_DISCOVERY.md), [Falco QA architecture](../qa/FALCO_QA.md), [v1.11.2 release notes](RELEASE_NOTES_v1.11.2.md) and [upgrade guide](../upgrades/UPGRADE_v1.11.2.md).

## v1.11.1 — QA hardening and Studio workflow browser coverage

Every exported frontend kit now includes a persistent per-Worker QA package: action-derived draft use cases, manifest fingerprints, action coverage, deterministic fixtures and executable contract/simulation tests. The Integration Kit requires host-specific workflow and browser tests. Live model evaluations remain behind an explicit, budgeted interactive QA command.

This release fixes QA test-count aggregation, adds explicit per-step simulation assertions, reviews the initial Copilot use cases, and adds host-specific Playwright E2E for Create from Connections/Manage/Create plus cancellation. The Worker runtime adds action protocol v3 for bounded sequential action workflows. Protocol v2 remains supported for older deployments; frontend-kit export detects the Worker's advertised capability. Existing Workers are not upgraded automatically.

See [Falco QA architecture](../qa/FALCO_QA.md), [v1.11.1 release notes](RELEASE_NOTES_v1.11.1.md) and [upgrade guide](../upgrades/UPGRADE_v1.11.1.md).

## v1.10.4 — Manual local project deletion

- Adds a trash-can control beside each project in the Local Projects sidebar.
- Requires typing the exact project name and confirming in a dedicated dialog.
- Warns when deleting the currently open project with unsaved editor changes.
- Deletes only local source and project snapshots. It never contacts Cloudflare or modifies the deployed Worker.
- Removes project operation records only when no other local project shares that Worker name.
- Refuses deletion during active operations, authentication, Test Lab sessions, active project locks or pending recovery transactions.

See [v1.10.4 release notes](RELEASE_NOTES_v1.10.4.md) and [upgrade guide](../upgrades/UPGRADE_v1.10.4.md).

## v1.10.3 — Dedicated Cloudflare Connections workspace

- Adds a dedicated **Cloudflare connections** workspace in the sidebar, following FOX Factory's working Connections tab and using Falco's existing authenticated local API and project-assignment engine.
- Checks the installed Wrangler version and CLI entry point before profile discovery; surfaces sanitized profile-discovery diagnostics without exposing credentials.
- Refreshes and verifies profiles, summarizes verified identities and accessible accounts, shows account IDs and Workers Scripts read verification, and supports copying account IDs.
- Adds per-profile account selection, verified default-account saving, friendly-name changes, OAuth reauthentication with an explicit shared-credential warning, and cancellable browser authorization.
- New profiles created in Falco use the `falco-` namespace. Existing Wrangler profiles remain discoverable and usable without renaming.
- Removes profile deletion from the Studio API and UI because Wrangler credentials are shared with FOX and other local applications. Cloudflare resources and existing project assignments are never changed by profile management.
- Keeps credentials inside Wrangler's encrypted OS storage. Falco stores only friendly names and verification timestamps in `.falco-connections.json`; FOX metadata remains separate in `.fox-connections.json`.
- Preserves the existing Create / Manage selectors, account-specific project assignment, and remote Worker discovery behavior.

See [v1.10.3 release notes](RELEASE_NOTES_v1.10.3.md) and [upgrade guide](../upgrades/UPGRADE_v1.10.3.md).

## v1.10.2 — Cloudflare Worker inspection dashboard and collapsible panels

- Adds a read-only Cloudflare Worker inspection panel beside Selected Worker in Manage. It shows account/connection identity, Worker URL, Cloudflare creation/modification dates, latest deployment and active traffic versions, runtime compatibility settings, binding names/types, and a live `/health` result with latency and runtime version.
- Worker inspection uses an account-scoped Cloudflare session and allowlisted metadata. It never returns binding values, action JSON, secrets, or credentials. Optional settings/deployment metadata failures degrade to partial diagnostics; a health check is read-only.
- Adds refresh controls and safe links to the Worker and its health endpoint.
- All optional side panels in Create and Manage start collapsed on a first visit. Open/closed preferences are saved locally per panel and restored on subsequent visits. Existing explicit actions may still reveal a relevant panel (for example, the deployment log after a build).
- Removes the simulated Assistant Preview from Create and removes its unused DOM updates and styles.
- Synchronizes the browser and Worker action-contract source, including the script-aware token estimator required by Studio; the Worker source runtime template advances to 1.10.1. Existing deployed Workers are not upgraded automatically.
- Installing the patch does not deploy, upgrade, or mutate any Cloudflare Worker.

See [v1.10.2 release notes](RELEASE_NOTES_v1.10.2.md) and [upgrade guide](../upgrades/UPGRADE_v1.10.2.md).

## v1.10.1 — Audio thresholds and token context visualization

Distinct audio cues mark 80% and 100% shared storage usage and 80% and 100% of the model's maximum input limit. Token usage is provider-measured after editing pauses (or on demand) and visualized against the maximum input limit when provider metadata is available. The previous arbitrary 8k/16k token warning bands have been removed. See [release notes](RELEASE_NOTES_v1.10.1.md).

**Release H / v1.12.4:** normalize Cloudflare Workers Settings API placement variants into Wrangler v4 schema (`mode: targeted` for targeted region/hostname/host/target), strip API-only placement metadata, and remove obsolete `usage_model` from recovered/refreshed Wrangler config. Refresh repairs projects reconstructed by earlier releases.


**Release I / v1.12.5 — Copilot orchestration recovery and provider reliability:** preserve completed action results across continuation failures and support continuation-only retries; add workflow IDs and step correlation; add one bounded action-schema repair before provider failover; add ordered primary + three-tier provider failover with independent secret bindings, per-tier rate-limit eligibility, attempt telemetry, total deadlines and bounded attempts; sanitize and expose per-attempt diagnostics; separate Worker transport HTTP status from application health body status; classify known load rejections separately from uncertain transport failures; retain ordered fallback configuration during project refresh/settings changes; improve Copilot action trace expansion, widget styling, navigation/scroll affordances and Examples library guidance. Worker runtime target: 1.13.0; action protocol remains v3.

**Release J / v1.12.6 — continuation timeout and ordered fallback settings closure:** increase the integrated Copilot client budget to 60 seconds while bounding the local proxy to 58 seconds total and 28 seconds per Worker request; preserve successful action results across timeout/retry and correct resumed workflow step accounting; expose exact local proposal-repair diagnostics; persist per-provider-attempt telemetry; redact continuation result summaries; and wire the Manage ordered-fallback editor through per-tier preflight, deployment secret injection, unchanged-binding preservation and request-scoped secret cleanup. Worker runtime source remains 1.13.0; no remote Worker deployment is implied. See [RELEASE_J.md](RELEASE_J.md) and [VALIDATION_J.md](VALIDATION_J.md).


**Release K / v1.12.7 — Copilot action-contract parity and Studio acceptance fixes:** make the user-approved 14-action Copilot manifest the canonical Factory source; regenerate Worker and QA action snapshots and fingerprints; keep exact fail-closed action validation; correct dynamic Studio version labels, Examples library/schema labels, action-capacity precision and first-step invalid-proposal messaging. No remote Worker deployment is implied. See [RELEASE_K.md](RELEASE_K.md) and [VALIDATION_K.md](VALIDATION_K.md).
