# Falco Studio Copilot — comprehensive discovery notes


> **V2 baseline notice:** This file preserves the detailed v1 discovery evidence as a historical baseline. It has not been fully re-interviewed or revalidated against every v2 workflow. The supplied frontend-kit action contract and the v2 implementation delta are authoritative for the current integration; see the final “V2 integration delta” section. Do not treat v1 parameter/result observations below as current v2 contract statements.

**Target Worker:** `falco-studio-copilot`  
**QA package revision:** `falco-studio-copilot-v2`  
**Framework:** GTL-AI / Falco Factory `1.11.2`  
**Discovery mode:** deep discovery, source-backed, read-only  
**Review decision:** pending; no discoveries approved

## 1. Executive result

| Measure | Result |
|---|---:|
| Existing discovery candidates reviewed | 18 |
| Existing candidate records retained for traceability | 18 |
| Existing candidates merged/deferred | 2 (one supporting navigation capability; one duplicate entry-state variant) |
| Newly discovered candidates | 38 |
| Final catalog records | 56 |
| Distinct user journeys after taxonomy | 47 |
| Supporting capabilities | 3 |
| Cross-cutting requirements | 3 |
| Negative scenarios | 3 |
| `supported` | 24 |
| `proposed` | 30 |
| `unsupported` | 2 |
| Capability gaps | 30 |
| Registered Copilot actions | 14 |
| Registered actions mapped to at least one meaningful candidate | 14 / 14 |
| Product areas examined | 11 |

The counts above describe **capability classification and record type**, not approval. All 38 new candidates have `reviewStatus: draft`. `DISC-UC-001` and `DISC-UC-018` remain deferred traceability records; `DISC-UC-012` is retained as a supporting primitive rather than a standalone journey. No discovery candidate has been approved. The 56 stable discovery IDs are preserved.

The existing QA package remains separate: `use-cases.json` contains 18 canonical cases (15 approved, 3 draft), `action-coverage.json` has 11 covered, 3 draft-covered and 0 uncovered actions, and there are 18 simulation fixtures. Those files and approval states were not changed.

### Main conclusion

The current Copilot is a narrow, confirmation-aware operator for a small set of local Studio operations. It is not yet a complete natural-language control plane for the full Factory application.

The strongest implemented journeys are:
- inspecting local projects and safe remote Worker metadata;
- listing/validating connection metadata;
- linking an existing Worker to a known local source;
- comparing a saved remote fingerprint;
- generating local project files;
- deploying a complete Create form to an explicit account;
- publishing already-prepared Manage edits;
- deleting one local project copy only;
- starting an eligible isolated Test Lab Preview.

The largest gaps are:
- exact account resolution across profiles/accounts;
- complete Create and Manage configuration through Copilot;
- read-only preflight/diff and detailed operation diagnostics;
- full inventory search/pagination;
- Test Lab lifecycle control and pre-first-deploy testing;
- safe release/KV/runtime lifecycle actions;
- local-vs-remote synchronization preview;
- backup/restore/clone/usage/export/connection-management workflows;
- mandatory clarification for ambiguous deletion.

## 2. Product surface inventory

This inventory describes the actual Factory UI/host implementation. A UI capability is not automatically a Copilot capability: only the 14 registered actions in `copilot/ACTIONS_MANIFEST.json` and their fixed handlers are directly invocable by Copilot.

### 2.1 Studio shell, navigation and local project selection

**Observed surface**
- Main workspaces: Create, Manage Workers, Cloudflare Connections.
- Sidebar/local project selector, Cloudflare status, authentication diagnostics and Falco Copilot launcher.
- Generic example workspace loader.
- Navigation and active-view state.
- Local project inventory, project loading and manual local source linking.
- Local project deletion and stale-local-project cleanup.

**Important state/dependencies**
- Local projects are Factory source folders, not Cloudflare resources.
- A local project can have an assigned connection/profile and Account ID.
- Project selection can trigger remote-to-local refresh in the ordinary Manage UI path (see §7.5).
- Copilot context includes active view, Create draft summary, selected Manage project and Connections selected profile. It does **not** include the remote Workers panel's selected account or selected remote Worker.

### 2.2 Create workspace

**Observed surface**
- Worker name and business identity.
- Provider selection (Anthropic, OpenAI, Gemini; legacy/mock behavior is handled separately).
- Model catalogue retrieval and model selection.
- Provider API key entry in a local UI field.
- Primary and additional allowed origins.
- Knowledge mode (embedded or KV) and Knowledge/FAQ content.
- Instructions/business context.
- Client Actions JSON/visual builder, schema validation and deterministic first-action simulation.
- Vertical presets/templates and a generic example workspace.
- Provider token measurement, model/provider preflight and a one-request provider check.
- Side-effect-free generation preview showing files, output path, local-exists state and diff.
- Local generation and optional Cloudflare deployment.

**Important dependencies**
- Provider keys are entered in the local UI, not Copilot.
- Changing provider clears the current provider key and may require model selection again.
- `/api/preview`, `/api/provider-models`, `/api/provider-token-count`, `/api/provider-check` and `/api/actions/validate` exist, but are not Copilot actions.
- `studio.create.configure` only accepts `workerName` and `provider`; the current instructions' mention of `business`/`model` parameters is not allowed by the registered schema.

### 2.3 Manage Workers and local project editing

**Observed surface**
- Select/open a local project and view safe project metadata.
- Edit business context/FAQ, instructions, allowed origins and Client Actions.
- Validate Actions and preview the local update diff.
- Update/deploy prepared edits.
- Inspect the live Worker, deployment versions, endpoint, safe binding names/types and `/health`.
- Test chat against a deployed Worker; this is a real provider request and returns a reply/proposed action, not execution of the website handler.
- Review remote state, saved baseline and accept a reviewed remote baseline.
- Stage a Worker version, test preview, promote staged version, roll back to a previously verified version.
- Enable/migrate Knowledge to KV, publish Knowledge revisions, inspect revisions and roll back a KV revision.
- Check runtime status and apply guarded official runtime upgrades.
- Change provider/model, replace provider secret, configure budgets/observability.
- Review usage and alerts using a local operations key.
- Review content history, preview/restore content, export project backup ZIP and clone a local project.
- Assign a project to a different connection/account.
- Open a verified live endpoint.

**Important state/dependencies**
- The ordinary Manage project load path defaults to remote refresh when an account is assigned. That refresh can write deployed settings/Knowledge into local files. It is not the Copilot `studio.worker.load` path: the Copilot handler explicitly loads with `refresh:false`.
- Managed update requires actual unsaved editor changes. It does not mean “edit the project for me.”
- The managed update pipeline checks remote baseline and preserves the existing provider secret. It can apply guarded runtime compatibility repairs/upgrades in specific cases.
- The Copilot confirmation context identifies Worker/account but does not provide a detailed section/file diff.
- Content history is bounded and optional; it is not a full project backup.

### 2.4 Cloudflare Connections and account management

**Observed surface**
- Add a friendly Wrangler connection profile.
- Initiate browser OAuth and cancel an in-progress authorization.
- Verify authentication and Factory compatibility.
- List accessible Cloudflare accounts for a profile, including account names/IDs in the UI.
- Select/save a default account.
- Rename a friendly connection.
- Reauthenticate a profile.
- Select a connection/account in Create, Manage project assignment and remote Workers.
- Authentication diagnostics: identity, auth method, secure storage state, selected account and Workers-read permission.

**Important state/dependencies**
- Wrangler/OS secure storage owns credentials. The UI restricts insecure/global-key fallback.
- Reauthentication replaces a Wrangler credential shared with FOX/other applications using that profile; the UI warns about this.
- Connection diagnostics do not test Deploy or KV write permission.
- Copilot can list/verify profiles, but it cannot enumerate the full account catalogue or mutate connection profiles.
- The Copilot context reads `authConnectionSelect` but not the remote Workers panel account selector or its selected Worker.

### 2.5 Remote Worker discovery and inspection

**Observed surface**
- Discover `falco-*` Workers in one selected Cloudflare account.
- Paginated account inventory in the host layer.
- Search/filter remote Worker cards by name/business in the UI.
- Inspect deployment versions, runtime metadata, endpoint, observability/settings metadata, binding names/types and health.
- Load/link a remote Worker to local source.
- Manual link-source fallback if automatic source discovery fails.
- Test deployed Worker chat.
- Export frontend integration kit.
- Separate destructive remote Worker deletion UI with exact typed name and a final confirmation.

**Important state/dependencies**
- Remote inventory is account-scoped.
- The underlying host can paginate the account inventory, but Copilot's `studio.workers.discover` returns only up to 25 names in a clipped text field.
- `studio.worker.inspect` returns safe metadata and binding names/types, not binding values/secrets.
- Automatic load first searches known local Factory/legacy source locations. If none exists, it rehydrates a supported Factory-managed project from verified deployed settings/content using the current official runtime template. It does not claim arbitrary custom-source recovery.
- The Copilot load path creates/links local source and does not modify Cloudflare; after rehydration, `loadManagedProject(..., refresh:false)` avoids a second refresh/overwrite.
- Remote deletion is a separate UI-only operation and is not registered for Copilot.

### 2.6 Deployment, job and remote-state operations

**Observed surface**
- Local generate, initial deploy and managed update.
- Account/session and Worker identity checks.
- Remote preflight/drift checks.
- Wrangler deployment and Cloudflare active-version confirmation.
- Secret preservation for ordinary managed updates.
- Optional provider/chat/action verification.
- Job polling, cancellation, release log and persisted operation history.
- Remote fingerprint state: clean, changed, missing or untracked; a remote/API failure is an action error, not a returned state.
- Reviewed remote-baseline acceptance.

**Important state/dependencies**
- `run_current` has only three modes: `generate`, `deploy`, `update`.
- Generate is local-only; deploy requires an explicit account and local provider key; update requires actual unsaved Manage edits.
- A deployed active version is not necessarily a fully ready application. Health/CORS/chat verification may be incomplete or skipped.
- Partial/unknown results must not be retried automatically.
- Copilot operation history returns only count/latest operation/latest status, not detailed job stages/reasons/verification.
- Remote-state comparison is a saved fingerprint comparison, not a source-code diff.

### 2.7 Test Lab

**Observed surface**
- Eligibility check for an existing deployed Worker.
- Start isolated temporary Preview.
- Test Lab chat and proposal display.
- Test-only action confirmations.
- Demo API GET/POST/PATCH/archive operations with request idempotency.
- API Inspector request/response history.
- End Test and verify cleanup.
- `cleanup_required` recovery after interruption.
- Emergency state if production markers/fingerprint checks fail; normal Factory operations are blocked.

**Important state/dependencies**
- Test Lab requires a configured `FALCO_TEST_LAB_API_KEY` in the Studio process for the Copilot start action; the Copilot action does not accept a key.
- The current Test Lab is for an already deployed Worker with one 100%-traffic active version and a supported runtime/binding layout.
- Start performs real provider requests and may incur usage.
- The Test Lab Preview is isolated; production is not deployed.
- Copilot can start a session but cannot inspect/chat/end/recover it.
- Emergency state is a manual-review stop, not a signal for automatic production repair.

### 2.8 Diagnostics, usage and observability

**Observed surface**
- Cloudflare auth/permission diagnostics.
- Remote Worker `/health`.
- Runtime status/upgrade diagnostics.
- Release/job log and persisted operation metadata.
- Usage metrics through the Worker `/operations` endpoint.
- Budget and quota alerts, failure/latency/token/KV-read metrics.
- Observability settings and maintenance/circuit-breaker behavior.

**Important state/dependencies**
- Usage requires an operations key entered in a local UI field; the UI clears the field after the request.
- Estimated cost depends on user-supplied pricing; it is not a billing invoice.
- Operation history is bounded, optional and metadata-only.
- Copilot has no general local project health, usage, job-detail or observability action.

### 2.9 Knowledge, runtime and release lifecycle

**Observed surface**
- Embedded Knowledge and KV-backed Knowledge.
- Embedded-to-KV migration with backup and runtime compatibility checks.
- KV revision listing, publish/read-back and rollback with expected-active revision guard.
- Official runtime version planning and guarded upgrade.
- Staged Worker versions, preview testing, promotion and verified rollback.
- Remote baseline acceptance.

**Important state/dependencies**
- Runtime auto-upgrade is allowed only for exact known official source fingerprints; customized/unknown runtime requires manual review.
- KV namespace and revisions are account-scoped.
- Worker version rollback and KV Knowledge rollback are separate operations.
- Copilot has no registered action for these lifecycle operations.

### 2.10 Backup, restore, clone, export and cleanup

**Observed surface**
- Bounded content snapshots and restore preview.
- ZIP backup from an allowlisted file set.
- Local project clone with new Worker name and no inherited account assignment.
- Frontend integration kit export from a verified remote Worker.
- Single local project deletion.
- Bulk stale-local cleanup after complete remote inventory and exact confirmation.
- Separate remote Worker deletion UI.

**Important state/dependencies**
- Content snapshots contain selected content (FAQ/instructions/Actions), not a full Worker/source/config backup.
- History is optional and bounded; disabling history removes snapshots and retained operation history.
- ZIP export excludes secrets/credential files.
- Clone creates local files only and must not be described as a deployed Worker.
- Stale cleanup deletes local copies only; remote Workers remain.
- Remote Worker deletion is a separate destructive Cloudflare mutation.

### 2.11 Registered action implementation audit

The runtime JS manifest (`copilot/actions.manifest.js`) matches `copilot/ACTIONS_MANIFEST.json` and the QA action definitions on all 14 action IDs/current schemas. The legacy `copilot/ACTIONS.json` has the same IDs but stale parameter/result contracts. The table below is based on `ui/copilot-actions.js` plus the actual local API/host implementations, not descriptions alone.

| Action ID | Required inputs / preconditions | Actual effects | Confirmation | Public result / failure / unknown behavior |
|---|---|---|---|---|
| `studio.navigate` | `view` in `create`, `manage`, `connections`; navigation must be allowed by current Studio/Test Lab state. | UI view state only; no project or Cloudflare mutation. | No. | Returns `view`. Fails if the target is unsupported or navigation is blocked. Safe as an early workflow step; not a standalone business outcome in most journeys. |
| `studio.create.configure` | `workerName`, `provider`; Create must already be active; app validates the name/provider. | Changes local Create form only. If provider changes, clears the local provider API-key field and may reset model selection. | Yes. | Returns `workerName`, `provider`, `modelNeedsSelection`, `apiKeyCleared`. Does not generate files or deploy. Current schema does not accept `business` or `model`, despite stale prose/legacy JSON. |
| `studio.connections.list` | No parameters. | Reads connection profile metadata and Wrangler readiness. The `/api/connections` route also calls `listProjects`, which can prune/migrate local history. No Cloudflare write. | No. | Returns `connectionCount`, clipped `profiles` text and `wranglerStatus`. At most 20 profile summaries are included; default Account IDs are masked; no complete account catalogue and no active verification of every profile. |
| `studio.connections.verify` | Optional `authProfile`, optional exact `accountId`; profile must be valid and no OAuth operation may be in progress. | Performs read-only Wrangler/Cloudflare identity and permission diagnostics; on successful compatible secure verification, writes `lastVerifiedAt` to local connection metadata. No remote resource mutation. | No. | Returns `authProfile`, `accountId`, `connected`, `workersRead`. Handler `ok:true` means diagnostic completed, not necessarily `connected:true`; Workers read may be `not_checked`. Deploy/KV write are not tested. |
| `studio.projects.list` | No parameters. | Reads local project inventory. `listProjects` also expires/prunes operation records, migrates/prunes content history, deletes operation history for projects with history disabled, and may set Test Lab emergency state if production markers are found. It scans a bounded local directory set (first 150 entries; returns at most 100 projects). | No. | Returns total count for the returned host inventory and at most 12 project summaries clipped to 700 characters. Broken/foreign folders may be skipped. Not a pure side-effect-free read. |
| `studio.project.inspect` | `folder` (local project folder); project must pass integrity checks. | Reads local project metadata and calls `testLab.scan`; if Test Lab markers are found in production fields, this can set emergency state and block future operations. It does not write project content in the normal case. | No. | Returns `workerName`, `provider`, `model`, `knowledgeMode`, `accountId`; no revision, full content, Actions, origins, budget or secrets. May fail on invalid project or surface emergency detection. |
| `studio.workers.discover` | `accountId` required (32 hex chars); optional `authProfile`; exact account must be accessible. | Reads/paginates one Cloudflare account's Worker inventory; no remote write. | No. | Returns `accountId`, `workerCount`, up to 25 `workerNames` in clipped text, and `inventoryComplete`. Backend inventory completeness does not mean every Worker name is present in the Copilot response. Fails on missing/ambiguous/inaccessible account. |
| `studio.worker.inspect` | `accountId` required, `workerName` required, optional `authProfile`; exact Worker must belong to that account. | Reads Cloudflare deployment/settings/subdomain/binding metadata and makes a bounded GET `/health`; no remote write. | No. | Returns `workerName`, health verdict, transport HTTP status, application-body status, runtime version, active deployment/version, endpoint and safe binding names/types. Transport success is not equated with application health. Does not return binding values/secrets or all Worker settings. |
| `studio.worker.load` | `accountId` required, `workerName` required, optional `authProfile`; exact Worker/account must be verified. If local source is absent, remote runtime/bindings/content must be supported and readable. | Reuses matching local/legacy source or reconstructs a new local Factory project from verified remote settings/content. Saves remote baseline and opens Manage with `refresh:false`. Cloudflare is read-only. | Yes. | Returns `workerName`, `folder`, `status`, `remoteResourcesChanged:false`. Fails closed for identity mismatch, unknown/newer runtime, same-version fingerprint mismatch, unsupported bindings, split deployment, unreadable Knowledge or invalid Examples checksum. Secrets are never exported. |
| `studio.project.remote_state` | `folder` (local project folder), assigned/verified account and remote baseline. | Reads local baseline and live Cloudflare fingerprint; no write. | No. | Returns `workerName`, `status`, `activeVersion`, `changeSummary`. Returned status is clean/changed/missing/untracked; a remote/API failure is an action error. It is not a source-code diff. |
| `studio.project.operations` | `workerName`. | Reads bounded local operation history; `operations()` prunes expired/corrupt records while reading. No Cloudflare write. | No. | Returns `workerName`, `operationCount`, `latestOperation`, `latestStatus`; not full event details, reason or verification report. History is optional and bounded (10 records/Worker, up to 3 days). |
| `studio.project.run_current` | `workerName`, `mode` in `generate`, `deploy`, `update`; current Create/Manage state must match. | `generate`: writes local project files only. `deploy`: writes local generated/config state and creates/updates the remote Worker in the exact Create account. `update`: publishes actual unsaved Manage edits to the existing Worker, remote-preflights and preserves provider secret; specific changes can trigger guarded runtime compatibility repair. | Yes. | Returns `workerName`, `status`, `url`, `accountId`. Poll timeout/cancel/partial result can be unknown/partial; action result omits detailed safe job events, verification statuses and stable operation ID. A deployed active version can still have incomplete readiness checks. Never retry automatically. |
| `studio.project.delete_local` | `workerName`, exact `DELETE LOCAL COPY` acknowledgement; project name/revision must still match. | Deletes one local project folder and eligible local operation history. Does not call Cloudflare; remote Worker is retained. | Yes. | Returns `workerName`, `localDeleted`, `cloudflareWorkerRetained`. Server rechecks exact name/revision and safe path. Stale revision/lock/unsafe path fails without deletion. Ambiguous local-vs-remote intent must be clarified first. |
| `studio.test_lab.start` | `folder`, exact `START ISOLATED TEST` acknowledgement; eligible managed project, exact account, existing Worker with one 100%-traffic active version, supported runtime/bindings, `FALCO_TEST_LAB_API_KEY` in Studio process. | Creates a temporary isolated Cloudflare Preview, starts Test Lab session and performs health/real-provider verification. Production Worker is not deployed. Failed cleanup may leave `cleanup_required`; emergency blocks normal operations. | Yes. | Returns `workerName`, `previewName`, `state`, `previewUrl`. Does not provide Test Lab chat/Inspector/end/recovery actions. Provider usage may be incurred. |

**Safe composition and sequencing**
- Read-only profile list → connection verification → account-scoped discovery → exact Worker inspection → local source load can be combined only when an exact Account ID is known; the complete flow is five actions.
- `navigate` must precede `create.configure` if Create is not active.
- `create.configure` does not complete the form; user/local UI input is still required before `run_current`.
- `run_current(update)` is valid only when actual Manage editor changes exist; it is not an edit action.
- `run_current(deploy)` requires explicit selected account and local provider key; the handler clears the key field after job acceptance.
- `project.delete_local` and `test_lab.start` are separate confirmed workflows; neither should be chained from an ambiguous request.
- The action controller permits at most five sequential actions, uses separate confirmations for confirmed actions, blocks duplicate action requests and stops after error/cancelled/unknown. No next action should be proposed after an unknown result.

## 3. Existing use-case audit

All 18 existing discovery candidates were reviewed against the registered manifest, handler and host implementation. Stable IDs are retained.

| Existing ID | Audit decision | Evidence-based correction/limitation |
|---|---|---|
| `DISC-UC-001` | Deferred as supporting capability | Navigation to Create/Manage/Connections is usually a step inside a larger journey, not a standalone product outcome. Stable ID retained. |
| `DISC-UC-002` | Retained | `create.configure` pre-fills only Worker name/provider; changing provider clears the local key and may require model selection. |
| `DISC-UC-003` | Retained, narrowed | Lists friendly connection profiles and cached safe metadata; it does not enumerate all accessible account names/IDs or actively verify every profile. |
| `DISC-UC-004` | Retained, narrowed | Diagnostic call success is not the same as `connected:true`; Workers read may be `not_checked`; Deploy/KV write are not tested. |
| `DISC-UC-005` | Retained, bounded | Total local project count is reported, but only 12 project summaries are serialized and the text is clipped. |
| `DISC-UC-006` | Retained, narrowed | Returns Worker/provider/model/knowledge mode/account metadata; revision metadata described in the manifest is not in the public handler result. |
| `DISC-UC-007` | Retained, bounded | Underlying inventory can be complete, but Copilot returns only 25 Worker names and a clipped string; exact Account ID is required. |
| `DISC-UC-008` | Retained | One exact Worker/account can be inspected; health is a bounded GET; only binding names/types are exposed. |
| `DISC-UC-009` | Retained, expanded | Load reuses a compatible local/legacy source or reconstructs a new local Factory project from verified deployed settings/content when the local folder is absent. It remains local-only and never deploys. |
| `DISC-UC-010` | Retained, narrowed | Compares saved deployment fingerprint metadata, not file-level local-vs-remote source/Knowledge diff. |
| `DISC-UC-011` | Retained, narrowed | Returns retained operation count and latest operation/status only, not full events, reasons or verification detail. |
| `DISC-UC-012` | Retained as umbrella | It combines three materially different modes. New cases `DISC-UC-020`, `021` and `022` specify local generation, first deployment and managed update separately. |
| `DISC-UC-013` | Retained | Deletes one exact local project copy only; revision/name checks apply; remote Worker remains online and unchanged. |
| `DISC-UC-014` | Retained, narrowed | Starts an eligible isolated Test Lab Preview; requires process-level test key and existing deployed Worker; does not cover session chat/Inspector/end/recovery. |
| `DISC-UC-015` | Retained, corrected | Discover/inspect/load works with an exact verified account. Load now rehydrates supported Factory-managed Workers remotely when local source is absent; unsupported/custom runtimes fail closed. |
| `DISC-UC-016` | Retained, narrowed | Reviews metadata, fingerprint state and latest operation summary; it is not a full health check, source diff or root-cause diagnostic. |
| `DISC-UC-017` | Retained as primary entry variant | Configure-form journey; navigation is conditional and the result is only local form prefill. |
| `DISC-UC-018` | Deferred/merged into `DISC-UC-017` | Same goal and final state; only entry view differs. Stable ID and canonical QA mapping retained for traceability. |

**Merge/deprecation mapping**
- `DISC-UC-018` → `DISC-UC-017`: duplicate entry-state variant, retained as a deferred traceability record.
- `DISC-UC-001`: retained as a support/navigation capability, not counted as an independent product journey.
- `DISC-UC-012`: retained as a broad legacy umbrella; its distinct operation outcomes are detailed by `DISC-UC-020` to `DISC-UC-022`.

No canonical QA use case was deleted or modified. The 15 approved and 3 draft canonical QA statuses remain intact.

## 4. Independently discovered user goals

All candidates below were discovered from the actual UI, host API and implementation. Every one is `reviewStatus: draft`.

| ID | User outcome | Classification | Priority* | Capability gaps |
|---|---|---|---|---|
| DISC-UC-019 | Create and prepare a complete new Falco | proposed | P0 | GAP-CREATE-FORM-COMPLETENESS, GAP-CREATE-PREFLIGHT, GAP-JOB-DIAGNOSTICS, GAP-CONFIRMATION-DETAIL |
| DISC-UC-020 | Generate local Falco project files without deploying | supported | P1 | — |
| DISC-UC-021 | Deploy a new Falco to an explicitly selected Cloudflare account | supported | P0 | GAP-CONFIRMATION-DETAIL, GAP-JOB-DIAGNOSTICS |
| DISC-UC-022 | Publish prepared Manage edits to an existing Falco | supported | P0 | GAP-CONFIRMATION-DETAIL, GAP-JOB-DIAGNOSTICS |
| DISC-UC-023 | Preview and validate a Create deployment plan before writing | proposed | P1 | GAP-CREATE-PREFLIGHT, GAP-CONFIRMATION-DETAIL |
| DISC-UC-024 | Find a named Falco Worker across accessible Cloudflare accounts | proposed | P0 | GAP-ACCOUNT-RESOLUTION, GAP-INVENTORY-SEARCH |
| DISC-UC-025 | Search and paginate the complete local and remote Falco inventories | proposed | P1 | GAP-INVENTORY-SEARCH, GAP-ACCOUNT-RESOLUTION |
| DISC-UC-026 | Diagnose a failed or incomplete deployment and choose safe recovery | proposed | P0 | GAP-JOB-DIAGNOSTICS, GAP-REMOTE-CONTENT-DIFF |
| DISC-UC-027 | Check whether a local Falco project is structurally healthy | proposed | P0 | GAP-LOCAL-PROJECT-DIAGNOSTICS |
| DISC-UC-028 | Explain detailed differences between local project content and deployed Worker | proposed | P0 | GAP-REMOTE-CONTENT-DIFF |
| DISC-UC-029 | Edit Falco instructions, Knowledge, Actions and allowed origins with Copilot | proposed | P1 | GAP-MANAGE-EDITING, GAP-CREATE-PREFLIGHT, GAP-CONFIRMATION-DETAIL |
| DISC-UC-030 | Validate and simulate Client Actions before publishing | proposed | P1 | GAP-ACTION-VALIDATION, GAP-LIVE-WORKER-CHAT |
| DISC-UC-031 | Manage the complete isolated Test Lab session lifecycle | proposed | P0 | GAP-TEST-LAB-LIFECYCLE, GAP-TEST-LAB-RECOVERY |
| DISC-UC-032 | Test a new Falco before its first production deployment | proposed | P0 | GAP-PREDEPLOY-TESTING, GAP-TEST-LAB-LIFECYCLE |
| DISC-UC-033 | Test a deployed Falco's live chat behavior safely | proposed | P1 | GAP-LIVE-WORKER-CHAT |
| DISC-UC-034 | Change provider/model or rotate a Falco's provider credential safely | proposed | P1 | GAP-PROVIDER-SETTINGS |
| DISC-UC-035 | Configure operational budgets, observability, Turnstile and usage guardrails | proposed | P1 | GAP-OPERATIONS-INSIGHTS, GAP-PROVIDER-SETTINGS, GAP-OPERATIONAL-GUARDRAILS |
| DISC-UC-036 | Stage, promote or roll back a verified Cloudflare Worker release | proposed | P0 | GAP-RELEASE-LIFECYCLE, GAP-CONFIRMATION-DETAIL, GAP-JOB-DIAGNOSTICS |
| DISC-UC-037 | Manage KV-backed Knowledge publication and rollback | proposed | P1 | GAP-KV-LIFECYCLE, GAP-CONFIRMATION-DETAIL |
| DISC-UC-038 | Retarget a local Falco project to another Cloudflare connection/account | proposed | P1 | GAP-ACCOUNT-RESOLUTION, GAP-PROJECT-RETARGETING, GAP-CONFIRMATION-DETAIL |
| DISC-UC-039 | Migrate a deployed Falco and its dependent resources between Cloudflare accounts | proposed | P2 | GAP-CROSS-ACCOUNT-MIGRATION, GAP-ACCOUNT-RESOLUTION |
| DISC-UC-040 | Restore a prior local content snapshot safely | proposed | P1 | GAP-HISTORY-BACKUP-CLONE, GAP-CONFIRMATION-DETAIL |
| DISC-UC-041 | Back up or clone a Falco project for recovery or experimentation | proposed | P2 | GAP-HISTORY-BACKUP-CLONE |
| DISC-UC-042 | Export a deployed Falco frontend integration kit | proposed | P2 | GAP-FRONTEND-KIT-EXPORT |
| DISC-UC-043 | Review Falco usage, performance and operational alerts | proposed | P2 | GAP-OPERATIONS-INSIGHTS |
| DISC-UC-044 | Clean up stale local project copies safely | proposed | P1 | GAP-STALE-LOCAL-CLEANUP, GAP-INVENTORY-SEARCH, GAP-ACCOUNT-RESOLUTION |
| DISC-UC-045 | Manage Cloudflare connection profiles through Copilot | proposed | P2 | GAP-CONNECTION-MANAGEMENT, GAP-ACCOUNT-RESOLUTION |
| DISC-UC-046 | Manually import a customized or unsupported local Falco source folder | proposed | P1 | — |
| DISC-UC-047 | Upgrade a Falco runtime safely | proposed | P1 | GAP-RUNTIME-UPGRADE, GAP-CONFIRMATION-DETAIL, GAP-JOB-DIAGNOSTICS |
| DISC-UC-048 | Accept reviewed remote changes as the new Factory baseline | proposed | P1 | GAP-REMOTE-BASELINE-ACCEPTANCE, GAP-CONFIRMATION-DETAIL |
| DISC-UC-049 | Delete a remote Cloudflare Worker through Copilot | unsupported | N/A | — |
| DISC-UC-050 | Recover arbitrary custom source code solely from a deployed Cloudflare Worker | unsupported | N/A | — |
| DISC-UC-051 | Clarify ambiguous local-versus-remote deletion requests | proposed | P0 | GAP-DELETE-INTENT-CLARIFICATION |
| DISC-UC-052 | Stop and recover safely from unknown, partial or interrupted operation results | supported | P0 | — |
| DISC-UC-053 | Protect credentials, secrets and binding values during Copilot operations | supported | P0 | — |
| DISC-UC-054 | Stop when a Cloudflare connection or account target is ambiguous | supported | P0 | — |
| DISC-UC-055 | Recover an interrupted or emergency Test Lab session safely | proposed | P0 | GAP-TEST-LAB-RECOVERY, GAP-TEST-LAB-LIFECYCLE |
| DISC-UC-056 | Synchronize a local project from its deployed Worker safely | proposed | P0 | GAP-REMOTE-CONTENT-DIFF, GAP-REMOTE-REFRESH-SAFETY, GAP-CONFIRMATION-DETAIL |

\* Priority is an analyst recommendation for human planning, not a schema field.

### Classification interpretation

- `supported` (24): the current Copilot can complete the stated bounded outcome with the existing handlers and required preconditions.
- `proposed` (30): a valuable goal, but one or more essential steps currently require manual UI work, an unregistered host route, a new action/handler or an architectural change.
- `unsupported` (2): remote Worker deletion through Copilot is an explicit product boundary; exact original source reconstruction from a deployed bundle without an original source/backup is not reliable or supported.

## 5. Ten most important user journeys

1. **Create and prepare a complete new Falco — `DISC-UC-019` (proposed).** This is the core onboarding outcome. It joins business intent, configuration, Knowledge, Actions, validation, generation and optional deployment. The current action can only prefill a small part of the form.
2. **Generate local project files without deploying — `DISC-UC-020` (supported).** It is a safe local-first step that lets users inspect and iterate before Cloudflare changes.
3. **Deploy a new Falco to an explicit account — `DISC-UC-021` (supported).** Deployment is a consequential operation that depends on exact account resolution, provider credentials and post-deploy verification.
4. **Discover, inspect and load an existing remote Worker — `DISC-UC-015` (supported with an exact account).** Load reuses an existing local source or reconstructs a supported Factory-managed project from verified remote configuration/content when the local folder is absent. This is the natural entry point for maintaining an existing installation.
5. **Review local project metadata, remote baseline and recent operation state — `DISC-UC-016` (supported, bounded).** Operators need to understand what exists before changing it; the current summary must not be mistaken for a full diagnostic.
6. **Publish prepared Manage edits safely — `DISC-UC-022` (supported).** This is the central ongoing-maintenance workflow. It depends on real unsaved edits, remote preflight and secret preservation.
7. **Diagnose a failed/partial/unknown deployment — `DISC-UC-026` (proposed).** A useful copilot must explain actual failure reasons and verification gaps before suggesting retry, rollback or recovery.
8. **Test a Falco in a complete isolated Test Lab lifecycle — `DISC-UC-031` (proposed).** Test Lab already has isolation, action confirmations, Inspector and cleanup; Copilot currently stops after starting it.
9. **Find a Worker across accessible accounts — `DISC-UC-024` (proposed).** Account resolution is a major operator pain point and a safety-critical prerequisite for every remote operation.
10. **Stage, promote or roll back a verified release — `DISC-UC-036` (proposed).** Release staging and exact-version rollback are valuable high-safety operations already exposed by Studio but absent from Copilot.

Other high-value journeys include first-deploy testing (`DISC-UC-032`), local-vs-remote content diff (`DISC-UC-028`), safe project retargeting (`DISC-UC-038`), KV Knowledge lifecycle (`DISC-UC-037`) and remote-to-local synchronization (`DISC-UC-056`).

## 6. Major workflow patterns

### 6.1 Create → preview → generate → deploy → verify

1. Clarify whether the user wants local generation or Cloudflare deployment.
2. Open Create if necessary.
3. Prefill only supported fields.
4. Complete missing form fields locally; keep provider key local.
5. Run dry-run preview, Actions validation and provider preflight.
6. Generate locally or deploy to one exact account.
7. Inspect the active Worker and readiness result.
8. Treat deployed-but-not-ready, partial and unknown outcomes distinctly.

Current Copilot supports only the prefill and run_current steps. Preview and preflight routes exist but are not actions.

### 6.2 Discover → verify account → discover Worker → inspect → load local project

1. List safe connection profile metadata.
2. Verify the exact profile/account.
3. Require an explicit Account ID if more than one account is available.
4. Discover Workers in that one account.
5. Inspect exact Worker health/deployment/binding metadata.
6. Link a supported local source folder with confirmation.
7. Do not refresh local content from remote in the Copilot load path.

This can fit the five-action sequential workflow only when the account is already resolved. If multiple accounts are present, the current action results/context cannot present the full choice set.

### 6.3 Review → diff → update

1. Identify the local project.
2. Read the saved remote fingerprint.
3. Obtain a read-only local-vs-remote diff.
4. Review exact sections/files to publish.
5. Apply local edits.
6. Recheck remote fingerprint.
7. Publish only after confirmation.
8. Verify active version/health and report any skipped checks.

Current Copilot can inspect metadata/fingerprint and publish already-prepared Manage edits. It cannot create the diff or edit the content itself.

### 6.4 Diagnose → verify → recover

1. Stop on failed/partial/cancelled/unknown.
2. Capture operation ID and safe stage/reason/verification details.
3. Inspect remote state and Worker health.
4. Determine whether the write actually occurred.
5. Recommend a precise recovery action.
6. Require a new confirmation before retry/rollback.

The current handler deliberately does not auto-retry, but its result contract is too small for full root-cause analysis.

### 6.5 Test Lab lifecycle

1. Check eligibility and process test-key availability.
2. Start the isolated Preview.
3. Test chat and review action proposals.
4. Confirm each Test Lab action separately.
5. Inspect API calls and sanitized results.
6. End the session and verify Preview cleanup.
7. If interrupted, recover only the exact temporary Preview.
8. If emergency is detected, block normal operations and require manual review.

Only step 2 is currently Copilot-accessible.

### 6.6 Release and Knowledge lifecycle

- Worker release lifecycle: stage → preview verify → fingerprint recheck → promote exact version → health verify; rollback only to an exact previously verified version.
- KV Knowledge lifecycle: inspect active revision → migrate/publish → read-back verify → record immutable revision; rollback uses expected active revision.
- Runtime lifecycle: compare exact known source fingerprint → back up → apply official changes → revalidate → deploy; customized runtime means manual review.
- These are distinct from the generic `run_current` action and should not be disguised as one generic deploy action.

## 7. Safety-sensitive workflows and invariants

### 7.1 Local deletion versus remote deletion

- `studio.project.delete_local` deletes one local Factory project copy and eligible local operation history.
- The host verifies exact name and revision and returns `remoteResourcesChanged:false` and `cloudflareWorkerRetained:true`.
- Remote Cloudflare Worker deletion is a separate UI control requiring typed exact Worker name and a final confirmation.
- The Copilot Instructions prohibit remote deletion and the action manifest has no remote-delete action.
- If the user says only “delete this Worker/project”, Copilot should ask whether they mean the local copy or remote Worker before proposing any destructive action. This exact clarification rule is a gap (`GAP-DELETE-INTENT-CLARIFICATION`).

### 7.2 Account/connection ambiguity

- Worker discovery, inspection and load require an explicit 32-character Account ID.
- The selected remote account/Worker is not in the Copilot context.
- The connection-list action does not return the full accessible account catalogue.
- Never infer an account from a Worker name, silently fall back to a default/environment account, or reuse a previous account without confirming scope.
- Stop if the exact target is unavailable.

### 7.3 Secret handling

- Provider API keys, Wrangler credentials, Cloudflare API tokens, Worker secrets and binding values must never be requested or returned through chat.
- Create/provider settings use local UI fields; the deploy handler clears the field after the job is accepted.
- Worker inspection returns binding names/types, not values.
- Connection listing returns safe profile metadata, not OAuth credentials.
- Usage operations key remains in the local UI field.
- If a user pastes a secret into chat, do not echo it; advise treating it as exposed and rotating through the secure local UI.

### 7.4 Deployment confirmation and unknown outcomes

- `run_current` requires confirmation for generate/deploy/update.
- Deploy confirmation context includes Worker/account/connection; update context includes Worker/account and says it publishes current unsaved edits. Neither displays a complete file/section diff.
- Managed update preflights remote baseline and preserves provider secrets.
- The deploy pipeline confirms active version, but health/CORS/chat checks can be incomplete or skipped.
- `partial`, `failed`, `cancelled`, `interrupted` and `unknown` are not success.
- The action controller stops after non-success and does not automatically continue/retry. This is a strong existing invariant.
- A safe operation-detail action is still missing.

### 7.5 Remote-to-local refresh can overwrite local content

This is a significant host-application safety observation:

- The ordinary Manage `loadManagedProject` path defaults to `refresh:true` for a project with an assigned account.
- `refreshProject` reads deployed public settings, origins, Actions and embedded/KV Knowledge, then writes those values into local managed files and updates the saved remote baseline.
- It rechecks the remote fingerprint before/after and validates the proposed project before replacing files.
- A content snapshot is attempted only when content changed; `makeSnapshot` returns `null` when history is disabled.
- Therefore, local content that differs from the deployed Worker can be replaced on Manage load without a user-facing file-level diff and without a guaranteed snapshot when history is disabled.
- **Important distinction:** the Copilot `studio.worker.load` handler explicitly passes `refresh:false`, so this remote refresh side effect does not occur in that Copilot load path.
- Proposed improvement: separate selection from synchronization, preview the remote-to-local diff, detect local divergence, require confirmation and require a backup if history is disabled (`GAP-REMOTE-REFRESH-SAFETY`).

### 7.6 Test Lab safety

- Test Lab uses a temporary isolated Preview and verifies the production fingerprint.
- It may make real provider requests and incur usage.
- The session has `cleanup_required` and `emergency` states.
- Global guards block conflicting Factory operations while cleanup/emergency state is active.
- Recovery may delete only the exact temporary Preview and must verify production remains unchanged.
- Emergency state is a stop/manual-review condition, not permission to repair production automatically.

### 7.7 Other destructive or stateful operations

- Project connection retargeting changes local assignment only; old remote Worker/KV resources remain in the source account.
- Remote baseline acceptance changes the local saved baseline, not the remote Worker; it requires exact Worker name, BASELINE acknowledgement, revision/fingerprint recheck and 100% active traffic.
- KV rollback is separate from Worker version rollback and requires expected-active revision.
- Runtime upgrades only apply to exact known official source fingerprints; custom/unknown runtime requires manual review.
- Stale-local cleanup requires a complete fresh remote inventory and revalidation of exact folder/name pairs immediately before deletion.
- Backups exclude secrets; clones are local-only and start without a Cloudflare account assignment.

## 8. Coverage analysis

### 8.1 Product area → use cases

| Product area | Use-case coverage |
|---|---|
| Studio shell/navigation | `DISC-UC-001`, `017`, `018`, `019`, `020`, `021` |
| Create workspace | `002`, `017`, `018`, `019`, `020`, `021`, `023`, `030`, `032`, `034`, `035` |
| Manage/local projects | `005`, `006`, `009`, `010`, `011`, `012`, `013`, `016`, `020`, `022`, `026`, `027`, `028`, `029`, `034`, `035`, `036`, `037`, `038`, `040`, `041`, `043`, `047`, `048`, `056` |
| Cloudflare Connections | `003`, `004`, `015`, `024`, `038`, `039`, `045`, `054` |
| Remote Worker inventory/inspection | `007`, `008`, `009`, `015`, `021`, `024`, `025`, `033`, `039`, `042`, `044`, `049`, `050` |
| Deployment/job/remote state | `010`, `011`, `012`, `016`, `019`, `020`, `021`, `022`, `026`, `028`, `036`, `047`, `048`, `052`, `056` |
| Test Lab | `014`, `031`, `032`, `055` |
| Diagnostics/usage/observability | `004`, `008`, `010`, `011`, `026`, `027`, `028`, `033`, `035`, `043`, `047`, `052`, `054`, `055` |
| Knowledge/Actions/KV | `029`, `030`, `037`, `040` |
| Release/runtime lifecycle | `022`, `026`, `036`, `037`, `047`, `048` |
| Backup/export/cleanup | `013`, `040`, `041`, `042`, `044`, `046`, `049`, `050` |
| Safety/authorization/recovery | `013`, `014`, `019`, `021`, `022`, `031`, `034`, `038`, `039`, `044`, `049`, `050`, `051`, `052`, `053`, `054`, `055`, `056` |

### 8.2 User-goal category → use cases

| User-goal category | Use cases |
|---|---|
| Create/configure/generate/deploy | `002`, `017`, `018`, `019`, `020`, `021`, `023`, `032` |
| Find/discover/import | `003`, `005`, `007`, `009`, `015`, `024`, `025`, `046` |
| Inspect/understand/compare | `004`, `006`, `008`, `010`, `011`, `016`, `026`, `027`, `028`, `033`, `043`, `048`, `053`, `054` |
| Modify/configure/maintain | `022`, `029`, `034`, `035`, `037`, `038`, `045`, `047`, `056` |
| Test/validate/verify | `014`, `021`, `023`, `030`, `031`, `032`, `033`, `052`, `055` |
| Recover/restore | `026`, `031`, `040`, `047`, `048`, `052`, `055`, `056` |
| Release/migrate/integrate | `036`, `038`, `039`, `042`, `047`, `048` |
| Backup/export/cleanup | `013`, `040`, `041`, `042`, `044`, `046` |
| Refuse/clarify/protect | `049`, `050`, `051`, `052`, `053`, `054`, `055` |

### 8.3 Registered action → use cases

All 14 registered action IDs are considered and mapped to at least one meaningful candidate. No action was excluded.

| Registered action ID | Mapped discovery cases |
|---|---|
| `studio.navigate` | `DISC-UC-001`, `017`, `019` |
| `studio.create.configure` | `002`, `017`, `018`, `019` |
| `studio.connections.list` | `003`, `015`, `045`, `054` |
| `studio.connections.verify` | `004`, `015`, `038`, `045`, `054` |
| `studio.projects.list` | `005`, `016`, `027`, `052` |
| `studio.project.inspect` | `006`, `016`, `022`, `027`, `029`, `030`, `034`, `035`, `037`, `038`, `040`, `041`, `043`, `047`, `053`, `056` |
| `studio.workers.discover` | `007`, `015`, `044` |
| `studio.worker.inspect` | `008`, `015`, `021`, `033`, `039`, `042`, `052`, `053` |
| `studio.worker.load` | `009`, `015`, `046`, `050` |
| `studio.project.remote_state` | `010`, `016`, `026`, `028`, `036`, `048`, `052`, `056` |
| `studio.project.operations` | `011`, `016`, `026`, `052` |
| `studio.project.run_current` | `012`, `019`, `020`, `021`, `022`, `029`, `032` |
| `studio.project.delete_local` | `013`, `051` |
| `studio.test_lab.start` | `014`, `031` |

### 8.4 Existing QA action coverage versus discovery coverage

`action-coverage.json` was not changed. Its current status is:

| QA action coverage state | Count |
|---|---:|
| Covered by approved canonical use case | 11 |
| Covered only by draft canonical use case | 3 |
| Uncovered | 0 |
| Explicitly excluded | 0 |

The three draft-only action rows are:
- `studio.project.run_current`
- `studio.project.delete_local`
- `studio.test_lab.start`

Discovery mapping does not approve these actions. Their canonical QA approval state remains unchanged.

### 8.5 Missing capabilities

The catalog references 30 gaps, grouped as follows:

| Gap | Missing capability | Impact |
|---|---|---|
| `GAP-ACCOUNT-RESOLUTION` | Full account catalogue and selected remote target context | Blocker |
| `GAP-INVENTORY-SEARCH` | Search/filter/paginate complete local/remote inventories | High |
| `GAP-CREATE-FORM-COMPLETENESS` | Set all safe Create fields through Copilot | High |
| `GAP-CREATE-PREFLIGHT` | Copilot dry-run, provider and action preflight | High |
| `GAP-MANAGE-EDITING` | Reviewed patch/read/write for Manage content | High |
| `GAP-CONFIRMATION-DETAIL` | Exact target and diff-bound confirmation summaries | High |
| `GAP-JOB-DIAGNOSTICS` | Safe operation detail, verification outcomes and operation IDs | Blocker |
| `GAP-LOCAL-PROJECT-DIAGNOSTICS` | Read-only local project health report | High |
| `GAP-REMOTE-CONTENT-DIFF` | Read-only local-vs-remote content/config diff | High |
| `GAP-LIVE-WORKER-CHAT` | Bounded live chat diagnostic action | Medium |
| `GAP-ACTION-VALIDATION` | Copilot-accessible Actions schema validation/simulation | Medium |
| `GAP-TEST-LAB-LIFECYCLE` | Test Lab status/chat/Inspector/end controls | High |
| `GAP-PREDEPLOY-TESTING` | Isolated runtime test for a new, not-yet-deployed Worker | High |
| `GAP-RELEASE-LIFECYCLE` | Stage/promote/rollback actions | High |
| `GAP-KV-LIFECYCLE` | KV migration/publication/revision rollback actions | High |
| `GAP-PROVIDER-SETTINGS` | Provider/model settings and safe secret rotation | High |
| `GAP-OPERATIONS-INSIGHTS` | Safe usage metrics/alert action | Medium |
| `GAP-OPERATIONAL-GUARDRAILS` | Budget/observability/maintenance/Turnstile-setting proposals | High |
| `GAP-CONNECTION-MANAGEMENT` | OAuth/profile rename/default/reauth actions | Medium |
| `GAP-PROJECT-RETARGETING` | Guarded local project account assignment action | High |
| `GAP-CROSS-ACCOUNT-MIGRATION` | Full Worker/resource migration orchestration | Medium |
| `GAP-HISTORY-BACKUP-CLONE` | Restore, backup download and clone actions | Medium |
| `GAP-FRONTEND-KIT-EXPORT` | Verified frontend ZIP export/download handoff | Low |
| `GAP-STALE-LOCAL-CLEANUP` | Guarded bulk stale-local cleanup | Medium |
| `GAP-SOURCE-LINKING-RECOVERY` | Remote-to-local rehydration for supported Factory-managed Workers | Resolved in Factory 1.12.2; arbitrary custom source remains unsupported |
| `GAP-RUNTIME-UPGRADE` | Runtime plan/upgrade actions | Medium |
| `GAP-REMOTE-BASELINE-ACCEPTANCE` | Explicit remote-baseline acceptance action | High |
| `GAP-DELETE-INTENT-CLARIFICATION` | Mandatory clarification before ambiguous deletion | Blocker |
| `GAP-TEST-LAB-RECOVERY` | Test Lab cleanup/emergency status/recovery action | High |
| `GAP-REMOTE-REFRESH-SAFETY` | Diff/confirmation before remote-to-local overwrite | High |

## 9. Important architectural observations

1. **There are multiple action-description sources with contract drift.** `copilot/actions.manifest.js`, `copilot/ACTIONS_MANIFEST.json` and the QA `actions-manifest.json` agree on the same 14 action IDs and current action schemas. `copilot/ACTIONS.json` has the same 14 IDs but is stale: it allows unregistered `business`/`model` parameters for Create, marks `accountId` optional for discover/inspect/load (current schema requires it), and exposes old Create result fields. `docs/copilot/FALCO_STUDIO_COPILOT.md` also has inconsistent prose: it says 14 actions in one section and 13 pinned actions/handler registrations elsewhere. The runtime JS manifest and current JSON/QA action definitions were treated as authoritative. This was the discovery-time state; v1.11.3 resolves the stale legacy JSON by regenerating it from the canonical JavaScript source and adds release/test drift gates.
2. **Instructions/Knowledge overstate account context.** They refer to selected remote Worker/account and verified account inventory being available to the Copilot, but `currentStudioCopilotContext()` does not inject the remote Workers panel account/Worker. `connections.list` returns profile summaries, not the accessible account catalogue.
3. **Action parameter schemas are stricter than some prose.** `workers.discover`, `worker.inspect` and `worker.load` require `accountId` in the registered manifest/handler, despite instruction prose describing it as optional. `create.configure` only accepts name/provider.
4. **Action results are intentionally small but too small for operations.** Result fields are mostly scalar strings/booleans/numbers. The handlers truncate inventory strings and discard safe job details. This is safe-by-default but limits diagnosis, full inventory and diff workflows.
5. **The workflow engine is conservative.** Sequential workflows allow at most five actions, require a separate confirmation for confirmed actions, prevent duplicate requests and stop after error/cancelled/unknown. This is a good safety baseline; longer workflows need explicit checkpoints rather than simply raising the step cap.
6. **The Copilot host is a fixed local proxy.** Model output can dispatch only registered handler IDs through a fixed local API; arbitrary filesystem, shell or HTTP execution is not part of the action path.
7. **Local and remote state are distinct.** Local deletion, project retargeting, remote refresh, deployment, baseline acceptance and remote Worker deletion have different side effects and must never be conflated.
8. **Remote refresh is a write to local state.** The ordinary Manage load path can replace local files with deployed values; the Copilot worker.load path avoids this with `refresh:false`. This distinction must remain explicit.
9. **The Test Lab is a separate workflow subsystem.** Its internal action controller and demo API are not the Copilot action manifest. Copilot currently starts the session but does not own the full lifecycle.
10. **The schema and action contract constrain product growth.** Schema v1 lacks step-level parameter/result/failure/recovery fields; the action result contract is scalar-oriented. These are schema/contract design decisions, not missing use cases.

## 10. Schema limitations and recommended extension (not applied)

Discovery schema v2 is now implemented. It provides dedicated fields for `recordType`, `productAreas`, `recommendedPriority`, `scopeDisposition`, `scopeRecommendation`, `relationshipType`, `canonicalRecordId` and `relatedRecordIds`. The earlier v1 limitations remain relevant for workflow detail:
- priority/severity;
- initial Studio view and selected local/remote state;
- expected action parameters at each step;
- expected intermediate result/state;
- side-effect scope (`local`, `remote`, `provider_call`, `none`);
- confirmation details/payload binding;
- expected final state;
- explicit failure-case and recovery arrays;
- test requirement matrix and test level;
- `mergedInto`/`parentUseCaseId` for traceable merges.

**Recommended future extension:** add optional fields in a later schema version rather than silently extending v2:
- `priority: P0 | P1 | P2 | P3`
- `initialStudioStates: string[]`
- `workflow.steps[].expectedParams: object`
- `workflow.steps[].expectedIntermediateResult: string`
- `workflow.steps[].sideEffects: string[]`
- `workflow.steps[].confirmation: object | null`
- `expectedFinalState: string[]`
- `failureCases: [{condition, expectedBehavior, recovery}]`
- `testRequirements: [{level, scenario, expectedResult}]`
- `mergedInto` and `relatedUseCaseIds`

The v1 catalog stores equivalent details in `preconditions`, `inputs`, `workflow.steps[].notes`, `workflow.branches`, `acceptanceCriteria`, `safetyConsiderations` and this document.

## 11. Open questions requiring human decisions

1. Should Copilot eventually edit instructions, Knowledge, Actions and origins directly, or produce a patch that the user reviews/applies in Studio?
2. Should account resolution scan all verified profiles by default, or only the profile/account explicitly selected by the user?
3. Should selected remote account/Worker be injected into Copilot context, or should all remote actions require the user to supply an explicit target?
4. Should remote Worker deletion remain permanently UI-only? Current Instructions explicitly say yes for Copilot.
5. Should Factory support full cross-account migration, or only local project retargeting with a manual migration checklist?
6. Should a new Worker be testable in an isolated Preview before its first production deployment?
7. Should Copilot own the Test Lab lifecycle, or should it only start the session and leave interactive testing/cleanup to the Test Lab UI?
8. What exactly should “healthy” mean: file integrity, configuration validity, provider connectivity, Cloudflare permissions, runtime compatibility, live chat, Client Actions, budget state or all of these?
9. Should remote-to-local refresh be opt-in with a diff/confirmation instead of happening automatically when Manage loads an assigned project?
10. What should happen when history is disabled and a remote refresh would overwrite local content: block, require ZIP backup, or ask for explicit no-backup confirmation?
11. What level of operation detail is safe and useful to return to Copilot without exposing raw logs, user content, provider responses or secrets?
12. Should the five-step sequential action limit remain fixed, or should longer workflows be represented as explicit resumable sub-workflows with checkpoints?
13. Which Create fields are suitable for model-controlled configuration, and which should remain local UI-only?
14. Should a provider/usage key be made available to host actions through a local secure field reference rather than being passed in action parameters?
15. Which priority should be assigned to release staging, KV migration, runtime upgrade, backups and usage reporting relative to Create and deployment diagnostics?

## 12. Priority recommendations

Priority is now a first-class schema v2 recommendation and is also mapped in `../product-spec.json`. The product specification is the consolidated scope/roadmap recommendation; the list below remains supporting discovery context.

### P0 — correctness and safety blockers
- Exact account resolution and selected-target context (`GAP-ACCOUNT-RESOLUTION`).
- Safe operation detail and unknown-result verification (`GAP-JOB-DIAGNOSTICS`).
- Mandatory local-versus-remote deletion clarification (`GAP-DELETE-INTENT-CLARIFICATION`).
- Diff/confirmation-bound deployment/update/refresh (`GAP-CONFIRMATION-DETAIL`, `GAP-REMOTE-REFRESH-SAFETY`).
- Complete project-health and remote-drift diagnostics (`GAP-LOCAL-PROJECT-DIAGNOSTICS`, `GAP-REMOTE-CONTENT-DIFF`).
- Test Lab lifecycle and emergency recovery (`GAP-TEST-LAB-LIFECYCLE`, `GAP-TEST-LAB-RECOVERY`).

### P1 — core operator productivity
- Full Create preflight and reviewed Manage editing.
- Search/paginate complete inventories.
- Stage/promote/rollback release.
- KV Knowledge lifecycle.
- Project retargeting and reviewed remote baseline acceptance.
- Local source import fallback and runtime upgrade.
- Safe content restore.

### P2 — lifecycle convenience and insights
- Connection profile management.
- Backup/clone and frontend kit export.
- Usage/alert insights.
- Full cross-account migration (subject to a product-scope decision).

## 13. Confidence and evidence limitations

**High confidence**
- Registered action IDs, parameters, confirmation flags and result fields.
- Handler preconditions, local/remote side effects, job polling and stop-on-unknown behavior.
- Actual Studio HTML/JavaScript controls and host API routes.
- Local project, remote-state, refresh, deployment, Test Lab, KV and runtime implementation paths.
- Existing QA counts and discovery schema constraints.

**Medium confidence**
- Relative user value and priority of proposed capabilities; these are architecture/product judgments derived from available UI and intended use, not stakeholder interviews.
- Whether all UI controls are visible in every runtime configuration; the source establishes the conditions and controls, but no live browser session was launched.

**Low confidence / not verified**
- Whether the deployed Cloudflare Copilot Worker currently contains exactly the local Instructions, Knowledge and action manifest in the archive.
- Actual production Cloudflare account inventory, deployed Worker versions, current credentials/permissions and provider availability.
- Actual provider response quality, billing, live Test Lab behavior and end-to-end browser usability.

**Deterministic local validation executed during discovery**
- `node falco-qa/cli.mjs validate --worker falco-studio-copilot` — PASS against the pre-product-spec schema v1 validator. It validated 14 actions, 18 canonical QA cases, 56 discovery candidates (24 supported, 30 proposed, 2 unsupported), 30 capability gaps, 18 fixtures, and zero uncovered actions.
- `node --test --test-reporter=spec falco-qa/falco-studio-copilot-v2/tests/contract/*.test.mjs falco-qa/falco-studio-copilot-v2/tests/simulation/*.test.mjs` — 36 passed, 0 failed, 0 skipped. These are existing deterministic contract/simulation tests; no new tests were added during discovery.
- These results predate the v1.11.3 taxonomy/product-spec implementation. See the release notes and final QA report for current validation.

**Execution restrictions honored**
- During the original discovery pass, no Actions manifest, action handler, Instructions, Knowledge, workflow engine, production configuration or Cloudflare Worker was modified.
- No provider API, Cloudflare API, live model evaluation, deployment, destructive operation or Test Lab session was run.
- The subsequent v1.11.3 product-spec hardening is documented separately; it does not implement any of the proposed capability gaps.
- Deterministic local validation is reported separately from live behavior; no live test is claimed.


## 14. Product taxonomy and relationship cleanup (v1.11.3)

The 56 records are now typed so they are not all counted as equivalent product journeys:

| Record type | Count | Treatment |
|---|---:|---|
| `user_journey` | 47 | Product outcomes and implementation planning units |
| `supporting_capability` | 3 | Reusable primitives; not counted as standalone journeys by default |
| `cross_cutting_requirement` | 3 | Invariants applied across workflows |
| `negative_scenario` | 3 | Refusal, clarification and safe-stop scenarios |

Relationship metadata preserves the original IDs while clarifying: `DISC-UC-018` is an entry-state variant of `DISC-UC-017`; `DISC-UC-019` is an umbrella create journey; `DISC-UC-015` is a composite remote-worker journey; `DISC-UC-001` and `DISC-UC-012` are supporting capabilities. No discovery record was deleted.

## 15. Product specification v1.0 (draft)

`../product-spec.json` and `../../../docs/copilot/FALCO_STUDIO_COPILOT_PRODUCT_SPEC_v1.0.md` consolidate the proposed product boundaries, top 10 user journeys, scope dispositions, P0–P3 recommendations, engineering foundations and implementation initiatives. Every discovery record is mapped exactly once. All scope decisions remain `recommended`; the product spec approval state is `pending`. Priority is an engineering judgment, not measured user demand.

Recommended scope dispositions are:
- `copilot_core`: Copilot should own the outcome, subject to exact context, authorization and testable handlers.
- `ui_assisted`: Copilot may explain, navigate or prepare; a trusted UI/native control performs the sensitive interaction.
- `defer`: valuable but not recommended for near-term implementation.
- `out_of_scope`: not a supported Copilot product goal.

## 16. Canonical action contract audit

The discovery audit found that `copilot/actions.manifest.js` and `copilot/ACTIONS_MANIFEST.json` represented the current 14-action contract, while a legacy `copilot/ACTIONS.json` in the discovery workspace was stale (Create exposed unregistered `business`/`model` fields and remote `accountId` requirements differed). In v1.11.3, `copilot/actions.manifest.js` is explicitly designated the single source of truth. `ACTIONS_MANIFEST.json` and `ACTIONS.json` are generated snapshots; the QA snapshot is separately synchronized by `falco qa sync`. A drift-check script and regression tests prevent stale copies from being silently accepted.


## V2 integration delta

This package is the active v2 QA/integration revision for the recreated `falco-studio-copilot` Worker. It retains the prior 56 discovery IDs and 18 canonical QA use cases, but the executable action contract comes from the supplied frontend-kit export. The host bridge now supports optional business/model prefill and selected-account context for Worker discovery/loading. Product approval remains pending. The previous Worker deployment was deleted before recreation under the same name; its old QA package is archived under `falco-qa/archive/` and is not active.


## Factory 1.12.2 — remote project rehydration

`studio.worker.load` now reuses a compatible local/legacy source when available. If none exists, the local Studio host reads the exact deployed Worker settings and content, validates a recognized Factory runtime, single active version, supported bindings, Actions, Examples checksum and embedded/KV Knowledge, then generates a new local `.generated/<worker>` project and records the live remote baseline. This operation performs Cloudflare reads only; it never deploys or changes the remote Worker. Generated deployments carry non-secret Factory/runtime version and runtime-manifest fingerprint bindings for future recovery. Secret values and arbitrary custom runtime edits are not recoverable; unknown/custom runtime or bindings fail closed.
