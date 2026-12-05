# Falco Factory v1.12.2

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
