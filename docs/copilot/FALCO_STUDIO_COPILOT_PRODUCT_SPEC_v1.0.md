# Falco Studio Copilot — Product Specification v1.0 (Draft)

**Status:** Draft for product review — not approved  
**Source:** v1.11.2 deep discovery catalog and capability-gap register  
**Target:** `falco-studio-copilot`

## Executive summary

This specification converts the source-backed discovery into a proposed product boundary, prioritized journey portfolio and implementation roadmap. It does not approve new capabilities or authorize implementation. All 56 discovery IDs are preserved and mapped to a record type and a recommended product disposition.

- Discovery records: **56**
- User journeys: **47**
- Supporting capabilities: **3**
- Cross-cutting requirements: **3**
- Negative scenarios: **3**
- Capability classifications: 24 supported, 30 proposed, 2 unsupported
- Recommended priorities: P0: 18, P1: 22, P2: 13, P3: 3

## 1. Record taxonomy

| Record type | Meaning | Treatment |
|---|---|---|
| `user_journey` | A user-visible outcome, possibly multi-step | Product-scope and QA planning unit |
| `supporting_capability` | Atomic primitive or reusable operation | Mapped to journeys; not counted as a separate product journey by default |
| `cross_cutting_requirement` | Safety/reliability invariant across journeys | Enforced across applicable workflows and tests |
| `negative_scenario` | Request/condition that requires refusal, clarification or stop | Negative reasoning and safety evaluation |

Relationship metadata preserves composites, sub-journeys and duplicate entry-state variants without deleting stable discovery IDs. `DISC-UC-018` is explicitly a variant of `DISC-UC-017`; `DISC-UC-001` and `DISC-UC-012` are supporting primitives. `DISC-UC-019` is an umbrella create journey, and `DISC-UC-015` is a composite remote-load journey.

## 2. Recommended product boundaries

- **Copilot core:** read-only discovery/inspection, bounded local configuration, explicit create/generate/deploy/update workflows, project diagnostics, safe diffs, recovery, test orchestration and operational summaries.
- **UI-assisted:** provider secret entry/rotation, OAuth/reauth, local file selection, final export/save interactions and other trusted native controls. Copilot can guide, navigate and prepare but does not handle secrets or arbitrary filesystem paths.
- **Deferred:** cross-account migration, runtime upgrades and high-impact release/KV operations until operation observability, dependency inventories, staging and rollback guarantees exist.
- **Out of scope:** reconstructing arbitrary custom source byte-for-byte solely from a deployed bundle. Supported Factory-managed project rehydration from verified deployed settings/content using the official runtime template is in scope, but it does not recover arbitrary code edits or secret values.
- **UI-only boundary:** remote Worker deletion remains a separate exact-name, explicit Studio UI operation.

## 3. Ten highest-value user journeys

| Rank | Discovery ID | Journey | Why it matters |
|---:|---|---|---|
| 1 | `DISC-UC-015` | Discover, inspect and link a remote Falco Worker | High-frequency operational task combining exact target resolution, remote discovery, inspection and safe local linking. |
| 2 | `DISC-UC-017` | Configure a new Falco from Manage or Connections | Core cross-view usability; removes manual navigation and makes the assistant context-aware. |
| 3 | `DISC-UC-019` | Create and prepare a complete new Falco | The central new-Falco lifecycle goal, spanning configuration, preflight, local generation and optional deployment. |
| 4 | `DISC-UC-021` | Deploy a new Falco to an explicitly selected Cloudflare account | A primary product outcome, provided account targeting, preflight and explicit deployment authorization are reliable. |
| 5 | `DISC-UC-022` | Publish prepared Manage edits to an existing Falco | Core maintenance workflow for publishing already-prepared changes safely. |
| 6 | `DISC-UC-024` | Find a named Falco Worker across accessible Cloudflare accounts | Resolves the recurring account-discovery problem without asking users for internal IDs unnecessarily. |
| 7 | `DISC-UC-026` | Diagnose a failed or incomplete deployment and choose safe recovery | Turns failed/unknown deployments into diagnosable, recoverable workflows without blind retries. |
| 8 | `DISC-UC-027` | Check whether a local Falco project is structurally healthy | Provides trustworthy local health/readiness checks before risky operations. |
| 9 | `DISC-UC-031` | Manage the complete isolated Test Lab session lifecycle | Makes isolated Test Lab useful end-to-end while preserving cleanup and production-safety guarantees. |
| 10 | `DISC-UC-056` | Synchronize a local project from its deployed Worker safely | Prevents accidental loss of local source during remote-to-local synchronization. |

## 4. Prioritized implementation roadmap

### INIT-000 — Canonical action contract and drift prevention (P0, foundation)

Make copilot/actions.manifest.js the single source of truth and generate every JSON/QA snapshot from it. CI and npm test must detect stale representations.

**Related discovery:** `DISC-UC-001`, `DISC-UC-002`, `DISC-UC-003`, `DISC-UC-004`, `DISC-UC-007`, `DISC-UC-008`, `DISC-UC-009`, `DISC-UC-012`, `DISC-UC-015`, `DISC-UC-017`

**Capability gaps:** None; this is an engineering foundation.

**Recommended deliverables:**
- One canonical runtime action definition
- Generated copilot/ACTIONS_MANIFEST.json and copilot/ACTIONS.json
- QA snapshot synchronization
- Contract drift test and CLI check command

**Acceptance criteria:**
- All action representations normalize identically
- Stale snapshots fail validation
- Generated snapshots are reproducible
- No duplicate manually maintained action contracts

**Dependencies:** None

**Risk notes:** Manifest changes must still be paired with a registered trusted handler and reviewed QA workflows.

### INIT-001 — Reliable Studio context and exact account targeting (P0, foundation)

Expose the selected remote connection, account and Worker context safely; add account catalogue resolution without silent defaults or cross-account fallback.

**Related discovery:** `DISC-UC-003`, `DISC-UC-004`, `DISC-UC-007`, `DISC-UC-008`, `DISC-UC-015`, `DISC-UC-024`, `DISC-UC-038`, `DISC-UC-045`, `DISC-UC-054`

**Capability gaps:** `GAP-ACCOUNT-RESOLUTION`, `GAP-INVENTORY-SEARCH`

**Recommended deliverables:**
- Bounded selected-target context
- Safe account catalogue action
- Friendly profile/account resolution
- Explicit ambiguity handling

**Acceptance criteria:**
- Copilot can explain the selected target
- Multiple matches require user choice
- No account-scoped action runs without exact verified target
- No credentials are returned

**Dependencies:** None

**Risk notes:** Account IDs are identifiers, not secrets, but must not be inferred or silently switched.

### INIT-002 — Operation observability and safe failure recovery (P0, foundation)

Expose safe operation IDs, stages, reasons and verification results so Copilot can diagnose partial, failed, interrupted and unknown outcomes.

**Related discovery:** `DISC-UC-011`, `DISC-UC-026`, `DISC-UC-052`

**Capability gaps:** `GAP-JOB-DIAGNOSTICS`, `GAP-CONFIRMATION-DETAIL`, `GAP-DELETE-INTENT-CLARIFICATION`

**Recommended deliverables:**
- Structured operation-detail read action
- Exact target/change preview in confirmations
- Recovery state model and inspect-before-retry guidance

**Acceptance criteria:**
- Unknown never becomes success
- No automatic retries after uncertain writes
- Confirmation identifies exact target and scope
- Recovery path is inspectable

**Dependencies:** None

**Risk notes:** Detailed operation output must redact secrets and sensitive payloads.

### INIT-003 — Protect local source and make synchronization explicit (P0, foundation)

Separate project selection from remote refresh; expose local health and content-level diff; require preview, backup and explicit confirmation before remote-to-local overwrite.

**Related discovery:** `DISC-UC-010`, `DISC-UC-016`, `DISC-UC-027`, `DISC-UC-028`, `DISC-UC-040`, `DISC-UC-048`, `DISC-UC-056`

**Capability gaps:** `GAP-LOCAL-PROJECT-DIAGNOSTICS`, `GAP-REMOTE-CONTENT-DIFF`, `GAP-REMOTE-BASELINE-ACCEPTANCE`, `GAP-REMOTE-REFRESH-SAFETY`, `GAP-HISTORY-BACKUP-CLONE`

**Recommended deliverables:**
- Read-only local project health report
- Content/config diff
- Refresh preview and overwrite confirmation
- Guaranteed backup or explicit no-history risk acknowledgement

**Acceptance criteria:**
- Opening Manage does not silently overwrite local files
- Remote-to-local and local-to-remote direction are explicit
- Changed files/sections are shown before writes
- A backup is verified before destructive refresh

**Dependencies:** INIT-002

**Risk notes:** Current ordinary Manage load path can refresh local files; this should be fixed independently of Copilot access.

### INIT-004 — Complete Create configuration and deployment preflight (P1, core_workflows)

Let Copilot configure safe non-secret Create fields, validate the full configuration and preview generation/deployment plans before local writes or remote deploy.

**Related discovery:** `DISC-UC-002`, `DISC-UC-017`, `DISC-UC-019`, `DISC-UC-020`, `DISC-UC-021`, `DISC-UC-023`, `DISC-UC-032`

**Capability gaps:** `GAP-CREATE-FORM-COMPLETENESS`, `GAP-CREATE-PREFLIGHT`, `GAP-CONFIRMATION-DETAIL`, `GAP-PREDEPLOY-TESTING`

**Recommended deliverables:**
- Expanded declarative Create fields
- Model catalogue selection/validation
- Provider and Client Actions preflight
- Dry-run file/diff preview
- Clear generate versus deploy branching

**Acceptance criteria:**
- No secret is requested in chat
- Form changes are previewed
- Generation remains local-only
- Deployment requires exact account and explicit confirmation

**Dependencies:** INIT-001, INIT-003

**Risk notes:** Changing provider may clear the existing provider key; this must be surfaced before applying.

### INIT-005 — Complete searchable local and remote inventory (P1, core_workflows)

Add structured search, filters and cursor pagination so Copilot can find resources beyond truncated first-page summaries.

**Related discovery:** `DISC-UC-005`, `DISC-UC-007`, `DISC-UC-009`, `DISC-UC-024`, `DISC-UC-025`, `DISC-UC-044`, `DISC-UC-046`

**Capability gaps:** `GAP-INVENTORY-SEARCH`, `GAP-SOURCE-LINKING-RECOVERY`, `GAP-STALE-LOCAL-CLEANUP`

**Recommended deliverables:**
- Local project search
- Remote Worker search and cursor pagination
- Completeness metadata
- Guarded stale-local candidate preview

**Acceptance criteria:**
- No absence claim from partial inventory
- Cleanup requires complete fresh inventory
- Results are bounded and structured

**Dependencies:** INIT-001

**Risk notes:** Bulk cleanup must revalidate exact folder/name pairs immediately before deletion.

### INIT-006 — Reviewed Manage editing and Client Actions validation (P1, core_workflows)

Allow Copilot to propose declarative edits to non-secret project content and policy, show exact diffs, validate Client Actions and simulate deterministic first actions before publish.

**Related discovery:** `DISC-UC-022`, `DISC-UC-029`, `DISC-UC-030`

**Capability gaps:** `GAP-MANAGE-EDITING`, `GAP-ACTION-VALIDATION`, `GAP-CONFIRMATION-DETAIL`

**Recommended deliverables:**
- Read/write patch model with allowlisted fields
- Before/after diff
- Client Actions schema validation
- Deterministic action simulation
- Separate publish confirmation

**Acceptance criteria:**
- No arbitrary code execution
- Only allowlisted fields are editable
- Invalid Actions cannot be published
- User reviews exact diff before deploy

**Dependencies:** INIT-002, INIT-003

**Risk notes:** Keep action proposals distinct from trusted host handlers and API credentials.

### INIT-007 — Complete Test Lab lifecycle and pre-deployment testing (P1, core_workflows)

Extend Copilot beyond starting a preview to inspect session state, run bounded test chat, view Inspector evidence, end sessions and recover cleanup_required states safely.

**Related discovery:** `DISC-UC-014`, `DISC-UC-031`, `DISC-UC-032`, `DISC-UC-033`, `DISC-UC-055`

**Capability gaps:** `GAP-TEST-LAB-LIFECYCLE`, `GAP-PREDEPLOY-TESTING`, `GAP-TEST-LAB-RECOVERY`

**Recommended deliverables:**
- Test Lab status action
- Bounded test-chat action
- Inspector summary action
- End/cleanup action
- Recovery status action
- Pre-first-deploy isolated test capability

**Acceptance criteria:**
- Preview remains isolated
- Provider usage/cost implications are disclosed
- Production fingerprint is checked
- Emergency state stops automation and requires manual review

**Dependencies:** INIT-002, INIT-004

**Risk notes:** Test Lab may make real provider calls and incur usage; all live tests require explicit budgets.

### INIT-008 — Operational visibility and runtime guardrails (P2, advanced_operations)

Expose safe usage, latency, failures, budget alerts, observability settings and provider status without exposing secrets or claiming estimated cost is billing truth.

**Related discovery:** `DISC-UC-033`, `DISC-UC-035`, `DISC-UC-043`

**Capability gaps:** `GAP-LIVE-WORKER-CHAT`, `GAP-OPERATIONS-INSIGHTS`, `GAP-OPERATIONAL-GUARDRAILS`, `GAP-PROVIDER-SETTINGS`

**Recommended deliverables:**
- Safe usage/alert summary
- Budget/observability proposals
- Explicitly authorized live-chat diagnostics
- Provider/model configuration handoff

**Acceptance criteria:**
- Metrics are labeled by source and confidence
- No secrets in responses
- Live diagnostics require explicit confirmation and bounded usage

**Dependencies:** INIT-001, INIT-002

**Risk notes:** Estimated costs must never be presented as actual invoices.

### INIT-009 — Release, KV and runtime lifecycle controls (P2, advanced_operations)

Consider staged versions, verified promotion/rollback, KV Knowledge revision management, runtime planning/upgrades and reviewed remote-baseline acceptance after core observability and recovery are reliable.

**Related discovery:** `DISC-UC-036`, `DISC-UC-037`, `DISC-UC-047`, `DISC-UC-048`

**Capability gaps:** `GAP-RELEASE-LIFECYCLE`, `GAP-KV-LIFECYCLE`, `GAP-RUNTIME-UPGRADE`, `GAP-REMOTE-BASELINE-ACCEPTANCE`

**Recommended deliverables:**
- Release preview/stage/promote/rollback
- KV revision preview/publish/rollback
- Runtime compatibility plan
- Baseline acceptance with exact diff

**Acceptance criteria:**
- Every write has an exact target and rollback plan
- KV and Worker rollback remain distinct
- Custom runtime requires manual review

**Dependencies:** INIT-002, INIT-003, INIT-007

**Risk notes:** High-impact lifecycle mutations should not be introduced before operation detail and staged validation exist.

### INIT-010 — Backup, restore, clone, export and cleanup (P2, advanced_operations)

Provide safe local backup/restore/clone and stale-copy cleanup, plus guided frontend-kit export and source-linking handoff.

**Related discovery:** `DISC-UC-013`, `DISC-UC-040`, `DISC-UC-041`, `DISC-UC-042`, `DISC-UC-044`, `DISC-UC-046`

**Capability gaps:** `GAP-HISTORY-BACKUP-CLONE`, `GAP-STALE-LOCAL-CLEANUP`, `GAP-SOURCE-LINKING-RECOVERY`, `GAP-FRONTEND-KIT-EXPORT`

**Recommended deliverables:**
- Verified backup archive
- Restore preview and confirmation
- Local clone with cleared account assignment
- Complete-inventory cleanup preview
- UI file-picker/export handoff

**Acceptance criteria:**
- Secrets excluded from backups
- Restore shows exact file scope
- Clone is clearly local-only
- Remote resources are never deleted by local cleanup

**Dependencies:** INIT-003, INIT-005

**Risk notes:** Do not imply a local clone is deployed or delete remote resources during local cleanup.

### INIT-011 — Connection lifecycle and cross-account operations (P3, later)

Consider safe profile management, local project retargeting and full cross-account migration after exact account resolution and resource dependency inventory are mature.

**Related discovery:** `DISC-UC-038`, `DISC-UC-039`, `DISC-UC-045`

**Capability gaps:** `GAP-CONNECTION-MANAGEMENT`, `GAP-PROJECT-RETARGETING`, `GAP-CROSS-ACCOUNT-MIGRATION`

**Recommended deliverables:**
- Guarded local project retargeting
- UI-assisted OAuth/reauth lifecycle
- Dependency-aware migration planner

**Acceptance criteria:**
- No credential values enter chat
- OAuth remains user-driven
- Migration has a complete resource inventory and rollback plan

**Dependencies:** INIT-001, INIT-005, INIT-009

**Risk notes:** Cross-account migration is a large stateful workflow with multiple independent resource types.

## 5. Non-negotiable safety invariants

1. Never silently select or switch Cloudflare accounts/profiles.
2. Never confuse local load/delete with remote deploy/delete.
3. Never expose credentials, API keys, OAuth tokens or binding values.
4. Never continue or retry automatically after unknown, partial, failed or interrupted writes.
5. Show exact target and change scope before destructive or remote writes.
6. Preview and back up before remote-to-local refresh; do not silently overwrite local files.
7. Test Lab stays isolated; emergency state requires manual review.
8. Live diagnostics disclose provider usage and require explicit bounded authorization.

## 6. Product decisions requiring owner review

- Confirm whether the proposed Copilot core/UI-assisted/deferred boundaries match the intended product direction.
- Confirm the P0/P1/P2/P3 sequencing; priorities are architecture recommendations, not measured user-demand rankings.
- Decide which Create fields Copilot may set declaratively; provider secrets must remain UI-only.
- Decide whether Copilot should be allowed to initiate live Worker chat diagnostics and Test Lab chat under explicit budgets.
- Confirm that remote Worker deletion remains UI-only.
- Confirm that connection OAuth/reauth and local source-folder selection remain user-driven UI interactions.

## 7. Evidence and limitations

This specification is based on the source-backed discovery artifacts and static implementation inspection. Priority is an engineering/product recommendation, not a measurement of user demand. It has not been validated by stakeholder interviews, product analytics or live browser observation. The deployed Cloudflare Worker may differ from the local source. No new capability is considered approved by this document.

## 8. Traceability

- Canonical discovery catalog: `discovery/discovery-catalog.json`.
- Capability gap register: `discovery/capability-gaps.json`.
- Machine-readable product specification: `product-spec.json`.
- Each discovery record has a stable ID, record type, product area, priority recommendation and scope disposition.
- The QA package remains separate: only human-approved and implemented journeys should be mapped into `use-cases.json` and approved for deterministic test coverage.

**Approval status: PENDING.** No discovery record, scope recommendation or roadmap initiative is approved by this artifact.
