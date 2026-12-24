# Browser E2E tests

A generic Playwright widget workflow test is included. The integration agent must add executable `.test.mjs` files here for the actual host application, not just the generic widget. Cover real navigation, form state, confirmation UI, cancellation, keyboard/accessibility and multi-step action flows. Approved use cases with `browser` in `testLevels` must reference the actual host-specific tests.

Default browser tests must mock the Falco `/chat` endpoint and host APIs. They must not contact an AI provider or production API. Use the host application's local test server and isolated test data. The QA runner executes only files in this directory when `falco qa browser` is explicitly requested.

Install the host project's Playwright development dependency and browser binary (`npm ci` followed by `npx playwright install chromium`) before running. If unavailable, tests must report skipped, never pass by default.
