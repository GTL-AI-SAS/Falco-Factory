# Falco Factory v1.9.2 — Browser CI hotfix

## Fix

The first existing-Worker chat flow in `tests/e2e/browser.mjs` sends a message to a remote-only Worker. Because remote-only Worker inventory does not include the local provider metadata, the Studio correctly treats the provider as potentially billable and asks for confirmation. Playwright automatically dismisses JavaScript dialogs when the test has no dialog listener, so the chat request was cancelled and the test timed out waiting for its mocked reply.

The test now explicitly waits for that confirmation, asserts that it is the expected real-AI-usage prompt, accepts it, and then verifies the mocked reply. The production confirmation safeguard is unchanged.

## Apply

1. Apply this patch to the Falco Factory v1.9.2 repository (after the v1.9.2 feature patch).
2. Extract the ZIP into the repository root, preserving the `tests/e2e/browser.mjs` path.
3. Commit and push the changed test file so GitHub Actions runs it.

No production application files, credentials, Cloudflare Workers, or deployments are changed.

## Validation

- `node --check tests/e2e/browser.mjs`: passed.
- `npm test`: 260 passed, 0 failed, 1 skipped.
- `npm run test:browser`: not executable in this build container because Chromium is blocked from navigating to the local loopback test server (`ERR_BLOCKED_BY_ADMINISTRATOR`). GitHub Actions should run the browser test in its normal Playwright environment.
