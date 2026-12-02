# Live model evaluations — explicit production opt-in

`use-cases.live.test.mjs` evaluates all 18 canonical use cases (15 approved, 3 draft) against the recreated `falco-studio-copilot` Worker and its configured Gemini model. The test suite lives in the v2 QA-package revision; `v2` is not a separate Worker name. It checks exact action sequences and parameters, confirmation requirements, workflow continuation, and final user-facing responses.

## What this proves — and what it does not

- Uses the real deployed Worker and real model.
- Uses synthetic results from `fixtures/simulation-fixtures.json` for every proposed action.
- Does not execute Studio host handlers, call Cloudflare APIs, deploy, delete, import, or start Test Lab.
- Consumes real `/chat` request/provider usage and may create normal Worker request logs.
- Reports exact chat HTTP requests; internal Gemini call counts and token usage are unknown unless the Worker exposes them.

The 18 canonical scenarios are expected to use 44 chat HTTP requests. Production budget is hard-capped at 60; no automatic retries are performed.

## Preflight

The Worker has already been created in Studio under the name `falco-studio-copilot`; do not create a second Worker. Verify its health endpoint returns HTTP 200, `status: "ok"`, and `actionProtocolVersion: 3`. Verify Gemini chat succeeds. The configured endpoint is `https://falco-studio-copilot.gtl-ai.workers.dev/chat`; the QA CLI checks `/health` before sending any model request.

## Production command

```bash
npm run falco:qa:live:v2
```

The CLI requires `--confirm-live`, `--allow-production`, an interactive terminal, the exact Worker name `falco-studio-copilot`, and typing `PRODUCTION`. Production is restricted to the 18-case `use-cases` suite and a maximum of 60 chat HTTP requests.

Other live tests in this directory (smoke and the sequential Create workflow) are supplemental and are not part of the production 18-case command. Run the `full` live suite only against a separately configured staging/isolated target.
