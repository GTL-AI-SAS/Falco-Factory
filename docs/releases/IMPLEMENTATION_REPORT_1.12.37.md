# Implementation report — Falco Factory 1.12.37 / Release AO

## Root cause

`liveResumeBrowserScenario` was a string whose contents were an async arrow-function expression. The test passed that string directly to `page.evaluate`. Playwright evaluates string expressions in the page; evaluating an arrow-function expression returns the function object itself rather than calling it. Function objects cannot be serialized as the evaluation result, so the test received `undefined`. The expected result object was therefore missing because none of the scenario assertions had executed.

This explains the exact failure:

```text
actual: undefined
expected: { passed: true, submittedRequests: 2 }
```

It was a browser-test harness defect, not evidence of a production authorization-dialog regression.

## Changes

- `falco-qa/falco-studio-copilot-v2/tests/browser/live-resume-dialog-harness.mjs`: export the scenario as `async function liveResumeBrowserScenario()`.
- `falco-qa/falco-studio-copilot-v2/tests/browser/live-resume-dialog.test.mjs`: retain `page.evaluate(liveResumeBrowserScenario)` and add a separate Node-only export-type regression test.
- Update current Factory version, release history and documentation to 1.12.37 / Release AO.

## Validation performed in this build environment

- `node --check` on both modified browser-test modules: PASS.
- Node-only scenario-export regression assertion: PASS.
- Playwright browser execution: NOT RUN. The build container does not have the Playwright package installed. The system Chromium binary also failed to complete a headless `--dump-dom` smoke test in this environment, so it is not used as a substitute for Playwright.
- Full Factory Technical Gate: NOT RUN. The archive does not contain `node_modules`; dependencies were not installed in this build environment.
- Release archive integrity: recorded separately after packaging.

The Windows Technical Gate remains the required end-to-end confirmation. In particular, verify that the browser test now returns `{ passed: true, submittedRequests: 2 }` and that all 13 browser tests pass with zero skips.

## Non-actions

No real provider request, Cloudflare API call, Worker deployment, connection change, local project mutation, credential read/write or production UI behavior change was performed.
