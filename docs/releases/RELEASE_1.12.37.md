# Release AO — Falco Factory 1.12.37

## Live resume browser regression harness fix

The Technical Gate failure in the Live AI authorization dialog browser test was caused by the test harness, not by the dialog or its credential/resume behavior.

The shared scenario had been stored as a string containing an async arrow function and passed directly to `page.evaluate`. Playwright evaluated the expression, which produced a function object; because functions are not serializable as page-evaluation results, Playwright returned `undefined`. The scenario body therefore never ran, and the assertion comparing the result with `{ passed: true, submittedRequests: 2 }` failed.

### Changes

- Export `liveResumeBrowserScenario` as an actual async function from `live-resume-dialog-harness.mjs`.
- Keep the browser call as `page.evaluate(liveResumeBrowserScenario)`, which causes Playwright to serialize and execute the function in the page context.
- Add a separate Node-only regression test asserting that the scenario export is a function. This check runs even when Playwright is not installed.
- Bump Factory to 1.12.37 / Release AO.

### Scope and safety

No production UI behavior changed. No credential, saved-vault, checkpoint, request-cap, diagnostic-mode, provider, qualification, Copilot action, Worker runtime, Cloudflare connection or deployment behavior changed. The existing browser scenario assertions remain intact; they are now actually executed when Playwright is available.

### Installation

Overlay the Release AO patch onto the existing Factory source, or extract the full 1.12.37 archive into a clean directory. Preserve `.generated`, `.falco-connections.json`, `.falco-operations`, `.falco-test-lab`, `.wrangler`, `.env*`, credentials and local projects. No `TESTS.json` re-import, Copilot configuration update or Worker deployment is required.

Run `npm ci`, then `npm run check`, then `npm run falco:qa:browser:v2`. The browser suite must execute with Playwright installed; a skipped browser test is not a pass. Run a fresh Technical Qualification after upgrading because the source artifact fingerprint changes.
