# QA package — falco-studio-copilot

This package was generated from the Falco frontend-kit export. It is a persistent specification and test harness for this Worker; it is not part of the deployed Worker runtime. The QA CLI discovers this directory from its matching `falco-spec.json`; no shared registry file needs to be overwritten when another Falco is added.

## What was generated

- `falco-spec.json`: Worker identity, version and action-manifest fingerprint.
- `actions-manifest.json`: the exact action snapshot used to generate this package.
- `use-cases.json`: 18 reviewed use cases (15 approved, 3 draft), including multi-step journeys.
- `action-coverage.json`: action-to-use-case coverage; draft-only coverage is not counted as approved coverage.
- `fixtures/simulation-fixtures.json`: deterministic mock proposals/results plus explicit expected-result assertions for every approved workflow step.
- `tests/contract/`: no-network manifest and specification checks.
- `tests/simulation/`: no-model deterministic workflow checks.
- `tests/browser/`: host-specific Playwright journeys against the actual local Studio UI with mocked chat/provider responses.
- `tests/live/`: explicitly gated live evaluations, including one real-model reasoning evaluation for each of the 18 canonical use cases (15 approved, 3 draft). Action results are simulated; host handlers and Cloudflare mutations are never invoked by this suite.

New action-derived use cases begin as `draft`. For this reviewed Copilot package, 15 use cases are approved because their action contracts, observable results and executable tests are grounded in the current Studio handlers. Three side-effect-heavy cases (generate/deploy/update, local deletion and Test Lab start) remain drafts pending separate product and recovery review. Never mark a guessed workflow approved.

## Commands

Run from the host application root:

```bash
node falco-qa/cli.mjs list
node falco-qa/cli.mjs validate --worker falco-studio-copilot
node falco-qa/cli.mjs contract --worker falco-studio-copilot
node falco-qa/cli.mjs simulate --worker falco-studio-copilot
node falco-qa/cli.mjs browser --worker falco-studio-copilot
```

Equivalent npm commands are available from this directory, for example:

```bash
npm --prefix falco-qa run simulate -- --worker falco-studio-copilot
```

Contract and simulation commands never call an AI provider. Browser tests launch the actual local Studio UI with a mocked `/chat` endpoint and isolated host fixtures. Install browser prerequisites with `npm ci` and `npx playwright install chromium`. If Playwright or Chromium is unavailable, tests are reported as skipped, not passed.

## Live evaluations — locked by default

Live tests must use `callFalcoChat` or `callFalcoWorkflow` from `falco-qa/lib/live-client.mjs`; the latter simulates action results without invoking host handlers. Live tests are deliberately not included in normal `npm test`, builds, deployments, app startup or chat conversations. They are not executed unless the developer explicitly runs `live`, supplies a suite and request budget, passes `--confirm-live`, and types the exact Worker name in an interactive terminal. Production additionally requires `--allow-production` and typing `PRODUCTION`; it is restricted to the 18-case `use-cases` suite and a maximum of 60 chat HTTP requests. See `tests/live/README.md`.

This Copilot QA package is explicitly configured for a production reasoning benchmark because the owner chose to test the currently deployed Worker. The target endpoint must exactly match `falco-spec.json`'s canonical `endpoint`. The CLI still requires `--allow-production`, `--confirm-live`, the exact Worker name, and typing `PRODUCTION` in an interactive terminal. Production runs are restricted to the 18-case `use-cases` suite and a maximum budget of 60 chat HTTP requests.

```bash
node falco-qa/cli.mjs live --worker falco-studio-copilot --target production --suite use-cases --max-requests 60 --confirm-live --allow-production
```

The `use-cases` suite runs 18 real-model scenarios and is expected to use 44 chat HTTP requests (26 action proposals plus 18 final responses); the 60-request budget leaves bounded headroom. The live client enforces one shared request budget and performs no automatic retries. Every proposed action is validated against the exported manifest; results are supplied by synthetic fixtures, so no host handler, Cloudflare API, deployment, deletion or Test Lab resource is executed. This evaluates model reasoning and action selection, not real side-effect execution. The requests still consume real provider usage and may appear in Worker logs or rate-limit counters. The metric is chat HTTP requests, not exact internal provider calls or token counts. Keep provider and Cloudflare secrets out of fixtures, source files and reports.

## Updating after action changes

Re-export the frontend kit after changing the deployed action manifest. Compare the new package with this one. Preserve approved use cases and custom tests. Use `sync` to add/update generated draft candidates without overwriting approved cases:

```bash
node falco-qa/cli.mjs sync --worker falco-studio-copilot
```

Review manifest drift and all changed workflows before accepting the updated package.
