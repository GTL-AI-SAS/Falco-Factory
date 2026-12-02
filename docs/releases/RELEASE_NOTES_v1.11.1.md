# Falco Factory v1.11.1 — QA hardening

## Highlights

- Fixes QA CLI test-result aggregation by running Node test suites with the TAP reporter and parsing both TAP and Node's spec summary formats.
- Refuses to record a false `0/0` pass when the test runner emits no recognized summary or executes zero tests.
- Reports fully skipped suites as `SKIPPED` and partially skipped suites as `PASSED WITH SKIPS`, rather than incorrectly labeling them as fully passed.
- Adds explicit expected-result assertions to deterministic workflow fixtures. Approved use cases must provide one observable expected result per step; simulations now verify those assertions.
- Curates the initial `falco-studio-copilot` use-case catalog: 15 approved use cases, 3 draft use cases, 14 registered actions, zero uncovered actions.
- Keeps generate/deploy/update, local deletion and Test Lab start as drafts pending separate side-effect, recovery and product review.
- Adds host-specific Playwright E2E coverage for Create from Connections, Create from Manage, Create from Create, and cancellation before form mutation.
- Strengthens contract tests for every approved use case, including parameter validity, confirmation requirements, declared result fields and explicit result assertions.
- Makes the generated QA contract test portable between Falco Factory and a standalone exported frontend-kit host repository.

## Validation performed

| Suite | Result |
|---|---:|
| Factory `npm test` | 347 passed, 0 failed, 1 skipped (platform-specific native launcher test) |
| Falco Studio Copilot contract | 18 passed, 0 failed |
| Falco Studio Copilot deterministic simulations | 18 passed, 0 failed |
| Falco Studio Copilot Playwright browser suite | 6 skipped because Playwright is not installed in this build environment; correctly not counted as passed |
| Standalone exported-kit portability contract | 3 passed, 0 failed |
| Standalone exported-kit portability simulations | 14 passed, 0 failed |

The actual local Studio UI workflow was also exercised in system Chromium through the DevTools Protocol with mocked chat responses. Four scenarios passed: Connections → Create → configure; Manage → Create → configure; configure directly from Create; and cancel configuration without mutating the form. These checks made zero AI model calls, zero provider calls and zero Cloudflare writes. This is a Chromium browser verification, not a claim that the Playwright suite executed.

Live model evaluations were not run. No provider calls were made. No Cloudflare Worker was deployed or modified.
