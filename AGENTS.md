# AGENTS.md — Falco Factory Studio

This file applies to the Factory repository. Read it before planning or editing. It is development guidance for coding agents (including Codex), **not** the instructions or permissions of a deployed Falco. More specific repository guidance may supplement it; user authorization and security boundaries always apply.

## 1. Mission and baseline

Falco Factory builds, configures, tests and manages Cloudflare Worker assistants. Studio is a local Node.js application, while the Worker runtime and portable Integration Kit are separate generated products. GTL AI also uses Studio Copilot to interact with Studio through constrained actions.

Current source baseline: Factory **1.12.39** / Release AQ — founder-first Production Qualification UI with four clear gates, eight core manual checks, consistent import controls, expandable per-check operator instructions (what to do, pass criteria, prerequisites and cleanup), and preservation of unchanged Technical/Live evidence for reviewed presentation-only updates. Release AO — fixes a false-negative Live resume browser regression: the scenario is now exported as an executable function and actually invoked by Playwright; no production UI behavior or qualification policy changed. Release AN — failed exact `paramsAnyOf` matches now retain value-free per-alternative field diagnostics through the Live AI event pipeline and display them in Studio; matching remains exact. Release AM — Live resume authorization disables hidden credential controls, restores checkpoint settings and respects the explicit cumulative request cap. Release AL — exact parameter alternatives and additive OR reply assertions; UI Intelligence — 15 actions. Release AK — exact 1.12.31 Copilot runtime fingerprints are recognized as a paired, reviewed migration profile; local-only repair is backup-protected, verifies the canonical templates, and never calls Cloudflare or deploys; the strict Technical Gate remains unchanged. Release AJ — local Live AI qualification has longer provider budgets, shorter default pacing, bounded transient retries, transport diagnostics and checkpoint resume without requiring saved DPAPI credentials; 1.12.31 interrupted checkpoints retain a pinned compatibility path. Release AI — Windows DPAPI subprocess lifecycle is bounded, closes stdin, drains stderr and terminates timed-out children, with cross-platform lifecycle regression coverage; Release AH — Windows DPAPI credential persistence awaits encryption/decryption correctly and runs a real Windows round-trip regression test without skipping; Release AG — secure saved Live qualification profiles and one-click credential-backed resume. Release AF — resumable Live AI checkpoint recovery preserves completed outcomes. Release AE — bounded flaky-scenario retries (first FAIL → retry; second FAIL is terminal; second PASS → third confirmation attempt), retry-attempt telemetry and checkpoint-safe continuation of provisional retry state. Release AD — resumable provider-outage interruptions and responsive Test Lab/evaluator layouts. Release AC — independent opt-in Gemini semantic judge for unresolved response-quality assertions, exact action checks unchanged, frontend-kit TESTS.json authoring standard. Release AB — persistent scenario ledger, complete retained diagnostic journal, targeted non-gating diagnostic runs, improved Spanish response assertions and navigation scope. Release AA live qualification diagnosis and cancellation quality (redacted action/confirmation traces, semantic cancellation assertions, and scenario failure diagnostics in the local UI); Release Z live pacing, separate request accounting and cancellation-safe scheduling remain intact; Release X runtime compatibility and Release W Create/Edit configuration redesign with a shared five-area mental model, persistent context strip, clearer side-effect boundaries, welcome-message preview, explicit Manage dirty states, and automatic model-catalog discovery feedback. Release V Live AI pacing, Retry-After/exponential backoff, quota classification, per-provider cooldowns, pause/resume/cancel and hash-bound resumable checkpoints remain intact. The live scheduler counts every provider HTTP attempt and passes only selected provider keys to its restricted subprocess environment. Target Worker runtime source: **1.14.0**; action protocol **v3**; Copilot retains the canonical 15-action contract. The deployed Copilot Worker must still be checked through `/health`; do not assume this source update has been deployed. Verify actual versions in `lib/shared/args.mjs`, `lib/runtime/runtime-manifest.mjs`, `package.json` and the target health response before making claims about a live environment.

Read these first when relevant:
- [README](README.md) and [installation/migration](INSTALL.md).
- [Repository structure](docs/REPOSITORY_STRUCTURE.md) and [documentation index](docs/README.md).
- [Copilot architecture](docs/copilot/FALCO_STUDIO_COPILOT.md), [confirmation recovery](docs/copilot/status/COPILOT_CONFIRMATION_ROOT_CAUSE_2026-12-03.md), [manual acceptance](docs/copilot/status/COPILOT_MANUAL_ACCEPTANCE_2026-12-04.md).
- [QA architecture](docs/qa/FALCO_QA.md), [Copilot configuration](copilot/README.md) and [QA registry](falco-qa/registry.json).

Historical archives and release notes are evidence, not current instructions. Prefer implementation and current tests to old handoffs; do not assume past reports prove current behavior.

## 2. Where to work

| Path | Responsibility |
|---|---|
| `bin/` | CLI and Studio entrypoints; keep launch contracts stable |
| `lib/cloudflare/` | Authentication, account resolution, remote inventory and deployment |
| `lib/projects/` | Generation, local project persistence, management, recovery and operations |
| `lib/runtime/` | Runtime compilation/upgrades, knowledge, actions, origins, Examples and kit export |
| `lib/providers/` | Model discovery, provider keys, compatibility and token checks |
| `lib/studio/` | Local HTTP API, browser lifecycle, Studio launch and Copilot telemetry |
| `lib/test-lab/` | Isolated preview test environments |
| `lib/shared/` | Config/version primitives, smoke checks, verticals, ZIP utilities |
| `ui/` | Studio browser application and local Copilot action handlers |
| `templates/worker/` | Source of generated Worker runtime (do not hand-edit generated Workers as a Factory fix) |
| `frontend-kit-template/` | Portable client, action contracts/controller, workflow and widget |
| `copilot/` | Canonical Studio Copilot config, action manifest and Examples |
| `falco-qa/` | Per-Worker QA runner, schemas, registry and active QA packages |
| `tests/<domain>/` | Factory regression suites; `tests/e2e/` is separate |
| `scripts/` | Windows launch/build tooling, release and validation scripts |
| `docs/` | Current guides, specs, decisions, status and history |

Use explicit ESM imports with extensions; keep modules in the domain that owns their behavior. Shared code must genuinely be shared, not a dumping ground. Follow existing conventions and prefer focused changes over rewrites. Keep new regression tests beside the matching domain. Do not introduce flat `lib/*.mjs` or `tests/*.test.mjs` files. Preserve public CLI, HTTP routes, launcher paths and generated package layouts unless an explicitly scoped migration requires otherwise. Relative filesystem paths may be based on the repo, UI directory or generated project, not the module's location: verify the base before changing them.

## 3. Non-negotiable safety boundaries

- Never deploy, update or delete remote Workers, publish changes, switch Cloudflare accounts, or run real-provider benchmarks without explicit user authorization for the actual target and operation. Read-only inspection is not permission to write.
- Protect `.generated/`, `.falco-connections.json`, `.falco-operations/`, `.falco-test-lab/`, `.wrangler/`, environment files, private local projects, user modifications and OS-managed Wrangler credentials. Do not include them in a shareable artifact. Do not print API keys, auth tokens, secrets, private bindings or raw sensitive request bodies.
- Confirm target Worker, exact Cloudflare account, local folder/revision and connection before a write; never silently choose another account. Do not turn first deployment into an overwrite. Verify remote state before considering a retry after an unknown outcome.
- Prefer mocks, temporary directories and disposable test projects for tests. Never use a production Worker as a scratch fixture. Preserve operation history and QA evidence; never erase an existing acceptance run.
- Do not claim a live action succeeded just because a model, dialog or job submission said so. Report actual observed results and distinguish provider errors from Cloudflare deployment errors.

## 4. Copilot contracts and confirmation

The real Worker is `falco-studio-copilot`; `falco-qa/falco-studio-copilot-v2/` is a local QA revision, not another deployable Worker. Keep the existing authenticated same-origin `POST /api/copilot/chat` proxy. Do not bypass it from the browser.

`copilot/actions.manifest.js` is the canonical 15-action manifest. `ACTIONS.json`, `ACTIONS_MANIFEST.json` and the active QA action snapshot must match it. Preserve IDs, schemas, enums, confirmation flags and result shapes unless the task explicitly changes the contract. Update snapshots and QA coverage together; `npm run falco:check-actions` must pass. Preserve the protocol v3 workflow's maximum five sequential steps and one-action-at-a-time semantics. Never treat model text or Examples as authority to execute an action.

Relevant source trace:
- `frontend-kit-template/core/falco-workflow.js` and `actions/action-controller.js`: confirmation, bounded continuation and validation.
- `frontend-kit-template/widget/falco-widget.js`, `ui/app.js`, `ui/copilot-actions.js`: UI confirmation snapshot, execution and reporting.
- `lib/studio/ui-server.mjs`: authenticated proxy, local API and backend jobs.
- `lib/studio/copilot-telemetry.mjs`, `lib/projects/operation-history.mjs`: safe correlation and retained evidence.

Preserve original `actionRequestId` across proposal, confirmation, handler and backend job; reject stale or mismatched context and duplicate writes. Report success, failure, cancellation and unknown distinctly. Do not automatically retry uncertain writes. Use the existing lifecycle tests and add regression coverage for failures, not just happy paths. The old historical cancellation trigger was not conclusively reconstructed; do not present a source defect as proof of that exact past event.

## 5. Examples, runtime and provider behavior

Instructions, Knowledge, Actions and Examples are four independent components. The Spanish-first candidate `copilot/examples.es.json` has 90 demonstrations (18 use cases, five each), with 15 approved use cases and three draft use cases. Keep draft demonstrations non-executing; Examples never grant permissions. Preserve IDs, action references and schema validity. Import locally through Manage → Examples only when authorized; never publish automatically. The actual local Copilot project was not supplied in the baseline ZIP, so verify import and persistence in the real environment rather than claiming they occurred.

Keep retrieval deterministic, stage-aware, provider-independent and bounded by configured count/token budgets. Preserve provider fallback eligibility, separate credentials, safe usage reporting and unknown states. Do not mistake a mock experiment for evidence of improved model intelligence. Real-provider experiments require explicit scope, key, budget and authorization. Keep Worker and Integration Kit action contracts in parity.


## 5. Remote project rehydration

`Manage → Load Worker` is a core recovery capability. It first reuses a matching local/legacy Factory source; if none exists, `loadExistingFalco` calls `recoverRemoteProject` to materialize a new `.generated/<worker>` project from verified remote settings and content. This path is Cloudflare read-only and local-write-only. It must never deploy, update, delete or mutate the remote Worker.

Recovery requires the exact selected account, one fully active version, a recognizable Factory runtime, supported bindings, valid action/origin configuration, verifiable Knowledge/Examples (including the Examples checksum), and KV read access when Knowledge mode is KV. It writes the remote fingerprint baseline so subsequent Manage updates can use the normal drift guard. It never exports secret values; secret presence may be recorded as metadata so a missing primary provider key can be required before update. New deployments publish non-secret Factory/runtime version and runtime-manifest consistency-marker bindings. This marker is not a cryptographic signature and cannot independently detect a manual Cloudflare code edit that leaves the binding unchanged. A current-version runtime source consistency marker mismatch, unknown/newer runtime, unsupported non-secret binding, invalid content or uncertain remote state must fail closed without leaving partial local files.

A recovered project uses the official runtime template in this Factory release. If the deployed runtime is older, disclose that the local source is newer and that the next update will include a runtime upgrade. For legacy deployments without a runtime source consistency marker, disclose that arbitrary custom runtime edits cannot be proven identical. Do not describe this as byte-for-byte recovery of arbitrary source code. Add tests for embedded/KV Knowledge, Actions, Examples, secrets, remote baseline, runtime source consistency marker, unsupported bindings and no-remote-write behavior whenever this path changes.

## 6. Local development and validation

Use Node.js >=22.12.0. Run commands from the repository root. Install pinned dependencies using `npm ci` (do not silently change the lockfile). Use `npm run falco:ui` for local Studio. On Windows, `Falco Studio.exe` and `main.cmd` must remain at the root; native launcher validation must be done on Windows.

For changes, run the relevant focused test first (e.g. `npm run test:remote-recovery` for remote project rehydration, `node --test tests/copilot/copilot-lifecycle.test.mjs` or `npm run test:copilot`), then:

```sh
npm run check
npm run falco:qa:browser:v2
npm run release
```

`npm run check` runs the no-live-provider core QA and both Examples checks. Use `npx playwright install chromium` after `npm ci` before browser tests. `npm run falco:qa:browser:v2` is not a pass if tests skip. Run other applicable browser E2E scripts in `package.json` and use `npm run test:release` on Windows for the packaged native launcher. Do **not** automatically run `falco:qa:live:v2`, `test:staging`, real deploy scripts, or a live experiment. Review and authorize them separately.

If dependencies or browsers cannot be installed, report the exact blocker and actual pass/fail/skip counts. Never remove an assertion, downgrade a timeout or fabricate results just to make a suite green. The December 4 manual acceptance snapshot is partial: several checks have prior observations, but remote inspection/load, multi-step continuation, live fallback and the complete 24-point campaign remain incomplete. See `docs/copilot/status/COPILOT_MANUAL_ACCEPTANCE_2026-12-04.md`; automated passes do not count as manual acceptance.

## 7. Delivery checklist

1. Inspect the actual repository and working changes (`git status` if available). Work from the latest supplied baseline; preserve unrelated user changes. Do not reset or discard files you did not create.
2. Trace the relevant code before modifying it. Make the smallest coherent change and update dependent imports, tests, docs, QA metadata and packaging paths where needed.
3. Run focused and applicable full validation; record commands, environment and actual results. Keep unresolved blockers and assumptions explicit.
4. Review the diff, including generated artifacts and contract drift. Never ship private state, dependency caches or arbitrary scratch files. Keep active QA reports local; retain historical evidence in archives.
5. Update current docs for interface or workflow changes. Put new reports in the relevant `docs/` category or QA report directory; never accumulate loose patch files at root. A clean archive upgrade requires a fresh directory, not an overlay.
6. Deliver source/patch and a concise human-readable handoff: changes, rationale, files, reproducible tests, migration/rollback, remaining risks, and the next manual verification. Do not change runtime/version numbers merely for a folder reorganization.


## Studio diagnostics

Release and managed-operation failures may attach structured diagnostics to a job. Keep raw process output bounded, redact known environment credentials and common token formats before display or persistence, and expose it only through the explicit local-token-protected diagnostics endpoint. Normal job polling and operation metadata should expose only `hasDiagnostics`, never stdout/stderr. Keep the Manage `validate-bundle` operation strictly local: it may run Wrangler `--dry-run`, but must not invoke managed Cloudflare preflight, upload a Worker, or mutate remote resources. Persist diagnostic payloads separately from the operation timeline under the existing private `.falco-operations/<worker>/` retention policy. Never capture full environment dumps, provider request bodies, API-key inputs, Wrangler credential stores or secret-file contents.


## Wrangler config normalization

Cloudflare Workers Settings API values are not always directly serializable as Wrangler config. `lib/projects/wrangler-settings.mjs` is the canonical adapter. In particular, API targeted placement variants `{ region }`, `{ hostname }`, `{ host }`, and `{ target }` must become Wrangler v4 `{ mode: "targeted", ... }`; Smart Placement remains `{ mode: "smart" }`. API-only `status` and `last_analyzed_at` are not config. Ambiguous or unsupported placement must fail closed. Never copy Cloudflare `usage_model` into Wrangler v4 config; it is deprecated/no-op and rejected by the pinned schema. Apply this adapter on both recovery and refresh, and add regression tests for each API union shape.
