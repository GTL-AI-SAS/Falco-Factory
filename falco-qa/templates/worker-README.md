# QA package — __WORKER__

This package was generated from the Falco frontend-kit export. It is a persistent specification and test harness for this Worker; it is not part of the deployed Worker runtime. The QA CLI discovers this directory from its matching `falco-spec.json`; no shared registry file needs to be overwritten when another Falco is added.

## Discovery-first integration (required before coding)

Complete `discovery/` and `product-spec.json` using the root `USE_CASE_DISCOVERY_AGENT.md` before implementing the host integration. The Discovery Agent must distinguish user journeys, supporting capabilities, cross-cutting requirements and negative scenarios; recommend scope dispositions and priorities; identify missing capabilities; and pause for human review. Product recommendations are not approvals. See `discovery/README.md`.

The discovery catalog is a product-scope proposal; `use-cases.json` is the later executable QA specification. Keep discovery IDs linked from canonical use cases after approval.

## What was generated

- `discovery/`: pre-implementation discovery catalog, capability-gap register and review notes.
- `product-spec.json`: draft product scope, record taxonomy, prioritized initiatives and explicit owner-review gate.
- `falco-spec.json`: Worker identity, version and action-manifest fingerprint.
- `actions-manifest.json`: the exact action snapshot used to generate this package.
- `use-cases.json`: one **draft** atomic capability case per registered action.
- `action-coverage.json`: action-to-use-case coverage; draft-only coverage is not counted as approved coverage.
- `fixtures/simulation-fixtures.json`: deterministic mock proposals and results.
- `tests/contract/`: no-network manifest and specification checks.
- `tests/simulation/`: no-model deterministic workflow checks.
- `tests/browser/`: integration-agent-owned browser journeys.
- `tests/live/`: explicitly gated live evaluations.

Action-derived use cases are intentionally `draft`. Complete the separate discovery stage first, obtain human scope approval, then map accepted discovery goals into these canonical cases. Combine actions into multi-step journeys where appropriate, document branches and recovery behavior, and mark a case `approved` only when its requirements and tests are complete. Never mark a guessed workflow approved.

## Commands

Run from the host application root:

```bash
node falco-qa/cli.mjs list
node falco-qa/cli.mjs validate --worker __WORKER__
node falco-qa/cli.mjs product --worker __WORKER__
node falco-qa/cli.mjs product --worker __WORKER__
node falco-qa/cli.mjs contract --worker __WORKER__
node falco-qa/cli.mjs simulate --worker __WORKER__
node falco-qa/cli.mjs browser --worker __WORKER__
```

Equivalent npm commands are available from this directory, for example:

```bash
npm --prefix falco-qa run product -- --worker __WORKER__
npm --prefix falco-qa run simulate -- --worker __WORKER__
```

These commands never call an AI provider. Browser tests may launch a local browser and local host application, but must mock `/chat` by default.

## Live evaluations — locked by default

Live tests must use `callFalcoChat` or `callFalcoWorkflow` from `falco-qa/lib/live-client.mjs`; the latter simulates action results without invoking host handlers. Live tests are deliberately not included in normal `npm test`, builds, deployments, app startup or chat conversations. They are not executed unless the developer explicitly runs `live`, configures an isolated/staging endpoint in `falco-spec.json`, supplies a suite and request budget, passes `--confirm-live`, and types the exact Worker name in an interactive terminal.

Configure only a staging or isolated target:

```json
{
  "name": "staging",
  "environment": "staging",
  "endpoint": "https://your-staging-worker.example.workers.dev/chat"
}
```

Then, only when intentionally needed:

```bash
node falco-qa/cli.mjs live --worker __WORKER__ --target staging --suite smoke --max-requests 5 --confirm-live
```

The live client in `falco-qa/lib/live-client.mjs` enforces the process-local request budget and performs no automatic retries. The metric is chat HTTP requests, not a claim about exact internal provider calls or token counts. Keep provider and Cloudflare secrets out of fixtures, source files and reports.

## Updating after action changes

Re-export the frontend kit after changing the deployed action manifest. Compare the new package with this one. Preserve approved use cases and custom tests. Use `sync` to add/update generated draft candidates without overwriting approved cases:

```bash
node falco-qa/cli.mjs sync --worker __WORKER__
```

Review manifest drift and all changed workflows before accepting the updated package.
