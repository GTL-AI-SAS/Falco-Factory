Falco Studio Copilot v2 — Gemini provider-card E2E fix

Apply:
1. Extract this ZIP into the root of your existing Falco-Factory repository.
2. Allow it to replace:
   falco-qa/falco-studio-copilot-v2/tests/browser/studio-create-workflow.test.mjs
3. Run:
   npm run falco:qa:browser:v2

What changed:
- The test now clicks the visible Gemini provider card instead of the visually
  hidden radio input.
- It explicitly asserts that the radio becomes checked after the card click.
- No Studio application code, Worker code, credentials, or deployment settings
  were changed.

The isolated Windows lock test passed. Do not change the locking implementation
based on the one intermittent EPERM from the parallel full-suite run; rerun
`npm test` to determine whether it reproduces.
