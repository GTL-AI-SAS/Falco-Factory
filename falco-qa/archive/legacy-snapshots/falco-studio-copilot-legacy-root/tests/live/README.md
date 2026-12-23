# Live model evaluations — explicit production opt-in

The `use-cases.live.test.mjs` suite evaluates all 18 canonical `falco-studio-copilot` use cases (15 approved and 3 draft) against the configured real model endpoint. It checks proposed action sequences, exact parameters, required confirmations, bounded workflow completion and final user-facing responses.

## Production execution boundary

- The deployed production Worker and its configured AI provider are real.
- Every action result is synthetic and comes from `fixtures/simulation-fixtures.json`.
- `callFalcoWorkflow` validates proposals against the exact action manifest.
- No Studio host handler is invoked.
- No Cloudflare API, deployment, deletion or Test Lab resource is executed.
- The test still consumes real provider usage and may create ordinary Worker request logs or count against rate limits.
- The three draft use cases are evaluated as proposals only; their product approval remains pending.

The 18 scenarios are expected to use 44 chat HTTP requests. The production budget is hard-capped at 60 requests. There are no automatic retries. This metric counts `/chat` HTTP requests, not exact internal model/provider calls or tokens.

## Configure production

The production endpoint is already recorded in `falco-spec.json` as the canonical Worker endpoint. The `production` target is explicitly enabled for this QA package only. The CLI additionally requires `--allow-production`, `--confirm-live`, an interactive terminal, the exact Worker name, and typing `PRODUCTION`. Production runs are restricted to the `use-cases` suite and at most 60 chat HTTP requests. The target endpoint must exactly match the canonical Worker endpoint.

Before running, open the health endpoint in a browser:

`https://falco-studio-copilot.gtl-ai.workers.dev/health`

Confirm that it returns `status: "ok"` and `actionProtocolVersion: 3`. If the field is missing or the value is not `3`, do not run the workflow suite; the deployed Worker needs its protocol-v3 runtime deployed first.

## Run all 18 production evaluations

From the host project root, in an interactive terminal:

```bash
node falco-qa/cli.mjs live --worker falco-studio-copilot --target production --suite use-cases --max-requests 60 --confirm-live --allow-production
```

The CLI asks you to type the exact Worker name and then type `PRODUCTION`. Both confirmations are mandatory.

## Scope

This is a real-model reasoning benchmark with simulated action results. It does not validate actual Studio handlers, UI effects, or Cloudflare side effects. Those require a separate staging/handler E2E suite. Keep provider and Cloudflare secrets out of fixtures, source files and reports.
