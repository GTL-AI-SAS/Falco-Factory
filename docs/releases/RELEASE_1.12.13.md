# Falco Factory v1.12.13 — Release Q

## Browser E2E localization and workflow harness fixes

This release corrects the ten browser-suite failures reported by Technical Qualification in v1.12.12. The six earlier technical suites were already green; the failures were concentrated in the browser fixtures and their assumptions.

### Changes

1. **Selected account context:** the browser test now accepts the English or Spanish context label, but still requires the selected 32-character account ID to be present. It does not relax the account identity check.
2. **Create confirmation selector:** the widget exposes a stable `data-falco-confirmation` hook. Browser tests use that hook rather than hard-coding the English accessible name `Confirm action`. The actual accessible label remains localized (`Confirmación de operación` in Studio).
3. **Request ID scope:** the sequential workflow browser test now defines request IDs in the Node test module scope as well as serializing the same values into the browser fixture. This removes the `ReferenceError: requestIds is not defined` in sequential, double-confirm and expiry scenarios.
4. **Cancellation contract:** declined and expired confirmations are handled locally by the widget. They do not invoke the action handler and do not send a needless continuation request to the model. The test now verifies this fail-closed behavior.
5. **Expiry timing:** the browser test now waits beyond the widget's enforced 1,000 ms minimum confirmation timeout; the previous 50 ms fixture setting was clamped by the product code and could never expire at the test's 120 ms wait.
6. **System browser support:** widget browser tests now honor `FALCO_CHROMIUM`, matching the other browser fixtures.

### Product behavior and safety

- The only widget runtime change is a non-semantic `data-falco-confirmation` attribute for stable test automation.
- Localized accessible labels are preserved.
- Cancellation still fails closed: no host action execution and no model continuation request after the user declines or confirmation expires.
- No Copilot action IDs, action parameters, Worker runtime, provider fallback behavior, or Cloudflare resources were changed.
- No deployment was performed.

### Validation

- `node --check` on all three browser test files: PASS.
- Full Factory `npm test`: 550 PASS, 0 FAIL, 1 SKIP (551 total).
- The full browser E2E suite could not be executed in this build environment: Chromium navigation is blocked by the sandbox browser policy (`ERR_BLOCKED_BY_ADMINISTRATOR`), including `data:` navigation. This is an environment limitation, not recorded as a test pass.
- User Windows browser suite must be rerun after installing this release. Expected: 10/10 browser E2E tests pass. If any test still fails, the new diagnostics should expose the remaining assertion.

### Upgrade

Close Studio, back up local state, install the new Factory package, run `npm ci`, and restart. Do not delete or recreate `falco-studio-copilot`; no Worker redeployment is required. Re-import the same `TESTS.json` only if Studio indicates that the suite fingerprint changed.
