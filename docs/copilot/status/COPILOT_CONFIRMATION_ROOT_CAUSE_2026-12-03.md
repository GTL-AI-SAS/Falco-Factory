# Falco Studio Copilot — confirmation and deployment recovery

**Date:** 2026-12-03  
**Factory source:** Release E / v1.12.1  
**Worker target:** `falco-studio-copilot`  
**Action protocol:** v3  
**Deployment performed:** No

## Executive finding

The supplied source contains a definite deployment-target mismatch. The `studio.project.run_current` action's `deploy` mode was implemented like a Create-form deployment, not like a deployment of an already-generated local project.

Before the fix:

1. The confirmation snapshot for `mode: deploy` called `assertLocalConfig()` and captured the independent Create form.
2. The action handler's deploy branch called `getCreateConfig({ requireAccount:true })` and posted that configuration to `/api/jobs`.
3. It did not resolve the existing project's folder, revision, saved account ID or Wrangler profile.
4. The backend treated a deploy without a `folder` as a Create-form job.

That is incompatible with the reported `falco-test-config` workflow, where the project already existed locally and its account assignment had been saved through Manage.

**This is a confirmed source-code defect, but it does not prove that it was the exact trigger of the historical confirmation cancellations.** The old confirmation helper returned only `true` or `false`, and the old UI collapsed several different conditions into a generic cancellation. No deployment request ID or backend correlation was retained for those attempts. The historical cancellation trigger therefore cannot be reconstructed from the supplied evidence.

The separate `provider_upstream_unavailable` / HTTP 503 event remains an AI-provider failure, not evidence of a Cloudflare deployment failure.

## Source trace and findings

| Area | Before-fix behavior | Finding |
|---|---|---|
| `ui/app.js` confirmation snapshot | Deploy captured the Create form and its key revision | The snapshot was not bound to the existing local project's identity and saved Cloudflare account |
| `ui/copilot-actions.js` `startCurrentProject` | Deploy called `getCreateConfig()` and posted a Create-style job | Existing local project deployment could target the wrong configuration |
| `lib/studio/ui-server.mjs` `/api/jobs` | `deploy` was not a managed-project operation | There was no first-deploy path that consumed a local folder and revision |
| `frontend-kit-template/core/falco-workflow.js` | Confirmation returned a boolean | Cancellation, expiration, invalid context and changed context were indistinguishable |
| Widget/action controller | Request ID was used locally but not propagated into the job | Confirmation and backend execution could not be correlated end-to-end |
| `lib/projects/operation-history.mjs` | Operation history was empty for the diagnostic query | This did not establish whether the failed attempts reached the backend |

## Implemented correction

### 1. Confirmation is bound to the actual target

For an existing local project, the confirmation snapshot now includes:

- Exact local folder and project revision
- Persisted Cloudflare account ID
- Saved Wrangler profile
- Project provider and model
- Credential-provider selection and key revision metadata
- Fallback provider/model selection and fallback-key revision metadata

The local project inventory must be loaded before confirmation. A project without a valid saved account assignment is rejected before confirmation. If the project/account context changes while the dialog is open, approval is invalidated.

For a new project that does not exist locally, the original Create-form path remains available.

### 2. Existing-project first deployment

The backend now supports a guarded `deploy` operation for an existing local project:

1. Resolve the exact project folder and revision.
2. Re-read the project before execution and reject revision drift.
3. Require an explicit saved Cloudflare account.
4. Resolve the Wrangler session and require an exact account-ID match.
5. Check that the remote Worker name is unused.
6. Set `force: false`; if the Worker already exists, stop and require Manage → Update.
7. Execute the existing deployment pipeline and verify the resulting job.

Provider credentials remain request-scoped. A key from the Create form is used only if the selected provider matches the local project's provider. A supplied fallback key requires its independent preflight authorization.

### 3. End-to-end request correlation and idempotency

The original `actionRequestId` is now sent in `X-Falco-Copilot-Action-Request-Id` to `/api/jobs` and returned in the safe job representation. It is retained in operation history when history is enabled.

A local idempotency index at `.falco-operations/copilot-action-index.json` stores only request IDs, Worker names, job IDs, timestamps and a SHA-256 request/credential fingerprint. It retains up to 5,000 entries for 30 days. It never stores provider keys. Reusing a request ID for a different payload is rejected; replaying a processed request cannot start a second deployment. If the previous operation cannot be reconciled, the result is unknown and the caller must inspect state rather than retry.

### 4. Structured lifecycle telemetry

The authenticated local endpoint `POST /api/copilot/telemetry` persists allowlisted events to:

`.falco-operations/copilot-lifecycle.json`

Events include action proposal, confirmation display, user confirmation/cancellation, context validation, handler invocation/result, backend request/response, project preflight and final state. The event schema excludes credentials, raw account IDs, arbitrary action parameters and free-form error payloads. Account IDs are masked in telemetry.

Browser console events use the same correlation ID. Telemetry persistence is best-effort and cannot change whether an action is authorized or executed.

### 5. Unknown outcomes and duplicate protection

- Confirmation expires after two minutes.
- A duplicate confirmation/dispatch with the same request ID shares one action execution.
- A timed-out handler emits one terminal unknown result; a late completion cannot overwrite it.
- HTTP 4xx is a known backend rejection.
- HTTP 5xx, network timeout, lost response or missing job status is treated conservatively as unknown.
- Unknown write outcomes do not trigger automatic retries.

## Regression coverage added

The new `tests/copilot/copilot-lifecycle.test.mjs` suite covers:

1. Successful confirmation
2. User cancellation
3. Changed project context
4. Changed account context
5. Expired confirmation
6. Unavailable context
7. Duplicate confirmation dispatch
8. Reused request ID with different action parameters
9. Duplicate action proposal
10. Mismatched action request ID
11. Successful workflow continuation
12. Existing local project deploy using saved account/revision rather than Create
13. Backend HTTP 4xx
14. Backend HTTP 5xx
15. Backend timeout
16. Successful backend acceptance followed by lost response
17. Accepted job with unavailable status
18. Late handler completion after timeout
19. Secret-free telemetry persistence
20. Invalid telemetry event rejection

`tests/studio/ui.test.mjs` additionally covers authenticated telemetry persistence, exact saved-account deployment, first-deploy refusal when the remote Worker already exists, duplicate request replay, persisted idempotency across a Studio restart, and request-ID reuse with a changed payload.

Browser tests were extended for double-click confirmation and expired confirmation. They are not considered passed until Playwright and Chromium actually run.

## Examples work

A separate Spanish-first import candidate was prepared at `copilot/examples.es.json` (library version 1.1.0). It retains all 90 demonstration IDs, 18 use cases, 15 approved / 3 draft boundaries, action references and result structures. The three draft use cases remain non-executing.

The candidate validates against the canonical 14-action manifest and includes Spanish-first retrieval tags plus English aliases. It has not been imported into the actual `falco-studio-copilot` project because that local project directory is not present in the supplied Factory archive. No existing Examples component was overwritten.

## Experiment plan

A quota-free A/B plan was run against the Spanish-first candidate using Gemini `gemini-3.1-flash-lite`, arms 0 and 3, one repeat, 18 canonical scenarios and a 2,000-token example context budget. The plan estimates 45 requests per arm / 90 total worst-case logical requests. `--plan` made no provider or Cloudflare calls. No live-provider benchmark was run.

See `docs/copilot/status/COPILOT_EXAMPLES_EXPERIMENT_PLAN_2026-12-03.md`.

## Deployment and acceptance status

- No Worker was created, updated or deployed during this recovery.
- `falco-studio-copilot` was not renamed or replaced.
- The disposable `falco-test-config` was not deployed.
- No Cloudflare account or production Worker was modified.
- The fresh 24-point manual acceptance record remains **0/24**. Automated tests do not count as manual acceptance.

See `docs/copilot/status/COPILOT_MANUAL_ACCEPTANCE_2026-12-03.md` for the new untouched checklist.


## Final source validation (December 3, 2026)

The post-fix validation completed in the working source tree before the final dependency-install attempt:

- Root Node suite: **465 tests, 464 passed, 0 failed, 1 skipped**.
- Action manifest consistency: passed; all 14 registered actions remain synchronized.
- Original Examples library: 90 examples, 18 use cases, 15 approved / 3 draft; schema and action references valid.
- Spanish-first candidate: 90 examples, same 18 use cases and approval boundaries; schema and action references valid.
- QA package validation: passed.
- Action contract: 18/18 passed.
- Handler suite: 6/6 passed.
- Workflow simulation: 18/18 passed.
- Provider fallback: 23/23 passed.
- Examples experiment tests: 11/11 passed.
- Quota-free A/B plan: 18 scenarios, arms 0 and 3, one repeat, 2,000-token budget, 45 worst-case logical requests per arm / 90 total. The plan explicitly made zero provider calls and zero Cloudflare calls.

### Browser validation limitation

The browser QA command discovered 10 browser tests but skipped all 10 because Playwright was not installed in the host project. An `npm ci` attempt was made; it could not complete because the npm registry hostname failed DNS resolution (`EAI_AGAIN registry.npmjs.org`). Therefore browser E2E is **not passed** and remains outstanding. Do not treat the all-skipped run as browser acceptance.

### Manual acceptance and deployment

- Fresh manual acceptance: **0/24**.
- Examples candidate: validated and ready for import, but not imported because the actual local `falco-studio-copilot` project directory was not present in the supplied archive.
- Production Worker deployment: not performed.
- Disposable `falco-test-config` deployment: not performed; requires the user's explicit authorization after review.
