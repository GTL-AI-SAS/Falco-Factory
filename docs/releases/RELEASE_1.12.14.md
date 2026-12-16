# Falco Factory v1.12.14 — Release R

## Purpose

This release corrects Browser E2E test expectations that treated legitimate local Copilot lifecycle telemetry as an operational API mutation, and that expected the wrong behavior for declined/expired confirmations.

The failures in the user's v1.12.13 Technical Qualification run were:

- Five tests failed because `POST /api/copilot/telemetry` was included in a blanket "unexpected POST" assertion. This endpoint is an authenticated local Studio diagnostics endpoint that persists allowlisted lifecycle metadata to `.falco-operations/copilot-lifecycle.json`; it is not a Cloudflare mutation or Worker operation.
- The Create cancellation test expected the word "cancelled" and a cancelled action result to be returned to the model. The actual widget intentionally resolves cancellation locally, leaves the form unchanged, and does not request another model continuation.
- The expiry test expected the user-declined message instead of the expiry-specific result and UI message.

## Changes

### 1. Telemetry-aware browser assertions

Updated:
- `falco-qa/falco-studio-copilot-v2/tests/browser/account-context-workflow.test.mjs`
- `falco-qa/falco-studio-copilot-v2/tests/browser/studio-create-workflow.test.mjs`

The tests now:
- Classify only `POST /api/copilot/telemetry` as an allowed local diagnostic write.
- Continue to fail on all other unexpected operational POST routes.
- Require telemetry responses to be HTTP 202.
- Require every captured event to be persisted to local operation history.
- Verify valid request/action identifiers and reject credential-like fields in telemetry payloads.
- Keep the assertions that discovery is read-only and Create configuration does not generate or deploy.

### 2. Create cancellation is tested as a local terminal outcome

The Create browser test now verifies:
- The localized "operation not executed" result.
- The Create form remains unchanged.
- The model receives no cancellation continuation request.
- A `user_cancelled` event with `reason=user_declined` is persisted.
- A terminal `final_state` event is persisted.
- No handler is invoked for the declined `studio.create.configure` action.
- Generate and deploy are never called.

The mocked chat adapter now throws if a cancelled action result is sent to it, making an accidental continuation a hard test failure.

### 3. Expiry has its own expected message

Updated `widget-workflow.test.mjs` to distinguish:
- User decline: configured cancellation message.
- Expiration: `La confirmación venció antes de ejecutarse. No se realizó ningún cambio.` plus the confirmation-card expiry message.

The test still requires zero execution of the declined/expired handler and no model continuation.

### 4. Additional unit regression

Added a direct `runSequentialActionWorkflow` unit test proving a cancelled action result:
- terminates with `status=stopped`,
- calls the abandon hook once,
- never calls the model continuation function.

## Scope / safety

- No production Copilot widget behavior changed.
- No Worker runtime or provider adapter changed.
- No action manifest or 14-action contract changed.
- No Cloudflare API calls, deployments, or remote resource mutations.
- Only test harnesses, one unit test, version metadata and release documentation changed.

## Validation performed

| Validation | Result |
|---|---:|
| Copilot lifecycle unit tests | 21/21 PASS |
| Provider fallback unit tests | 28/28 PASS |
| Qualification unit tests | 12/12 PASS |
| Combined targeted tests | 61/61 PASS |
| `node --check` modified JS/MJS files | PASS |
| Version module | 1.12.14 |
| ZIP integrity | PASS |

### Browser E2E limitation

The browser E2E suite was attempted with system Chromium, but this build environment blocks navigation to local loopback test servers with `ERR_BLOCKED_BY_ADMINISTRATOR`. Full npm installation was also unavailable because the environment cannot resolve `registry.npmjs.org` and the offline cache lacks a dependency. Therefore:
- Browser E2E is **not claimed PASS** by this build.
- `npm run check` was **not run** in this environment.
- The user's Windows Technical Qualification rerun is required to verify the 10 browser cases and close BROW-003 through BROW-005.

## Next action

Install v1.12.14, then run Production Qualification → Run Technical Gate. Do not recreate or redeploy `falco-studio-copilot`. Keep Production Ready false until Technical, Live AI and all 40 manual acceptance tests pass.
