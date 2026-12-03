# Live model evaluations — explicit production opt-in

`use-cases.live.test.mjs` evaluates all 18 canonical use cases (15 approved, 3 draft) against the recreated `falco-studio-copilot` Worker and its configured Gemini model. The test suite lives in the v2 QA-package revision; `v2` is not a separate Worker name. It checks exact action sequences and parameters, confirmation requirements, workflow continuation, and final user-facing responses in English or Spanish. A final-response assertion is not allowed to weaken action/parameter correctness.

## What this proves — and what it does not

- Uses the real deployed Worker and real model.
- Uses synthetic results from `fixtures/simulation-fixtures.json` for every proposed action.
- Does not execute Studio host handlers, call Cloudflare APIs, deploy, delete, import, or start Test Lab.
- Consumes real `/chat` request/provider usage and may create normal Worker request logs.
- Reports exact chat HTTP requests; internal Gemini call counts and token usage are unknown unless the Worker exposes them.

The 18 canonical scenarios are expected to use 44 chat HTTP requests. Each production run first performs one side-effect-free provider canary, so a complete run is expected to consume 45 chat HTTP requests. The hard cap remains 60. The canary must return a non-empty final reply and must not propose an action.

The live runner spaces request starts by 8.5 seconds, below the default 10 requests/minute/IP rate limit, and waits one full interval after the canary before starting the scenarios. Do not use the Copilot chat from the same public IP while the benchmark is running. No automatic retries are performed. A Worker-level HTTP 429 (`rate_limited`) is distinguished from a provider-level rate limit (`provider_rate_limited`, usually HTTP 503 with `providerStatus: 429`). The live circuit breaker stops additional scenarios after a rate-limit response, or after two consecutive provider/network infrastructure failures. Remaining scenarios are reported as skipped rather than generating more doomed requests.

Release A records each scenario in a separate JSONL channel after its final assertion (including failures and skips). The JSON report retains all 18 canonical IDs in order, even when preflight blocks the run or a record is missing. Inspect `liveDiagnostics.actionTraces`, `traceCount`, `recordedTraceCount`, `complete`, `missingIds` and `reportingErrors`. A missing record is explicitly marked `not_run` or `blocked`, not passed; inconsistent or malformed records cause reporting failure. Traces include action IDs, safe parameter summaries, confirmation decisions and synthetic result statuses; account IDs, credentials, tokens and secret-like values are redacted.

## Preflight

The Worker has already been created in Studio under the name `falco-studio-copilot`; do not create a second Worker. Verify its health endpoint returns HTTP 200, `status: "ok"`, and `actionProtocolVersion: 3` and, for the Release A baseline, `runtimeVersion: "1.11.1"`. Verify Gemini chat succeeds. The configured endpoint is `https://falco-studio-copilot.gtl-ai.workers.dev/chat`; the QA CLI checks `/health` before sending any model request.

## Production command

```bash
npm run falco:qa:live:v2
```

The CLI requires `--confirm-live`, `--allow-production`, an interactive terminal, the exact Worker name `falco-studio-copilot`, and typing `PRODUCTION`. Production is restricted to the 18-case `use-cases` suite and a maximum of 60 chat HTTP requests.

Other live tests in this directory (smoke and the sequential Create workflow) are supplemental and are not part of the production 18-case command. Run the `full` live suite only against a separately configured staging/isolated target.

When a Worker returns Release D `providerDiagnostics`, the live client records only bounded, redacted provider metadata: provider name, fallback flag, attempt status, safe error code/upstream status, duration, and known token usage. It never records prompts, provider response bodies, API keys or secret values. Older Worker runtimes that do not return this field are reported without inferred provider-attempt counts.
