# Falco Studio Copilot — QA package revision v2

**Actual Cloudflare Worker:** `falco-studio-copilot`  
**QA package directory/revision:** `falco-qa/falco-studio-copilot-v2/`  
**Action protocol:** v3  
**Provider:** Gemini  
**Manifest source:** `copilot/actions.manifest.js`, pinned from the supplied `falco-studio-copilot-frontend-kit` export  
**Canonical endpoint:** `https://falco-studio-copilot.gtl-ai.workers.dev/chat`

Important: `v2` is the local integration and QA-package revision, not a separate Worker name. The previous deployment named `falco-studio-copilot` was deleted; the new Worker was created in Studio under that same name. The active Factory UI proxy, action manifest, QA registry and live runner all target the recreated Worker. The previous QA package is archived under `falco-qa/archive/` and is not registered.

## Scope

- 15 actions from the Factory canonical manifest: the original 14 Studio actions plus semantic local UI navigation.
- The importable `TESTS.json` suite contains 36 live scenarios and eight core founder-facing manual checks. The previous 44-case manual catalogue is archived under `falco-qa/archive/` and is not part of the production gate.
- `MANUAL_SHOWCASE.json` is a separate Studio-only catalogue of ten single-prompt, single-action demonstrations. Studio displays it in Quality & Observability; operators copy a prompt and paste it into Copilot. It is not imported as `TESTS.json`, does not satisfy manual acceptance coverage, and never changes Production Qualification evidence.
- 19 stable canonical use cases (15 approved, 4 draft), with deterministic fixtures; the semantic UI navigation case remains draft pending browser acceptance.
- 56 discovery records and 30 capability gaps carried forward from the previous source-backed discovery baseline. The new integration delta updates account-context and Create-form findings; discovery/product approval remains pending.
- Contract, handler, deterministic simulation, browser E2E and explicitly gated live-model suites.

## Run deterministic validation

From the Factory root (the CLI `--worker` value is always the actual Worker name):

```bash
node falco-qa/cli.mjs validate --worker falco-studio-copilot
node falco-qa/cli.mjs contract --worker falco-studio-copilot
node falco-qa/cli.mjs handler --worker falco-studio-copilot
node falco-qa/cli.mjs simulate --worker falco-studio-copilot
node falco-qa/cli.mjs browser --worker falco-studio-copilot
```

Or run the complete deterministic suite without browser dependencies:

```bash
npm run falco:qa:core:v2
```

The full non-live command including browser E2E is `npm run falco:qa:full`. Browser tests use the real Studio UI and fixed local handlers with mocked chat/Cloudflare APIs. They do not deploy or mutate Cloudflare.

## Controlled local experiments (Release E)

Use `npm run falco:qa:experiment -- --project falco-studio-copilot --arms 0,3 --repeats 1 --max-requests 90 --plan` for a no-quota plan. This is separate from the live production benchmark. It uses the official Factory runtime with a snapshot of saved inference configuration, the same strict evaluator, and synthetic results. It has no production endpoint and does not execute Studio handlers. Use `--suite held-out` for independent wording variations with the same workflow assertions; use `--confirm-live` and the interactive `LOCAL PROVIDER CALLS` confirmation only when ready to consume dedicated test-provider quota. See [Release E](../../docs/releases/RELEASE_E.md) for full instructions, limitations and the JSON report fields.

## Live Gemini reasoning benchmark

The 18-case suite sends real `/chat` requests to the recreated `falco-studio-copilot` Worker and uses synthetic action results. It tests model reasoning and workflow planning without executing any host action handler or Cloudflare mutation. Production use is limited to 60 chat HTTP requests, requires interactive exact-name and `PRODUCTION` confirmations, and never runs from `npm test` or `falco:qa:full`.

Before the 18 cases, the CLI sends one side-effect-free provider canary. It must return a non-empty reply without proposing an action; otherwise the suite aborts before any use-case scenario. A complete benchmark is expected to use 45 chat HTTP requests: one canary plus 44 canonical workflow requests. The CLI enforces a minimum 8.5-second gap between request starts, including a full gap between the canary and the first scenario, to remain below the default 10 requests/minute/IP limit. Avoid using the same Worker from the same public IP while the benchmark is running.

Worker-level `429 rate_limited` responses are distinguished from provider-level Gemini rate limits (`503 provider_rate_limited` with `providerStatus: 429`). The live circuit breaker stops after any explicit rate-limit response or two consecutive provider/network infrastructure failures; remaining scenarios are marked skipped without additional requests. No automatic retries occur.

Each scenario emits a redacted action trace to TAP output and the JSON report, including proposed action IDs, safe parameter summaries, confirmation decisions, synthetic result statuses and any unexpected extra action. Account IDs, auth profile identifiers, credentials, tokens and secret-like values are redacted. Failed exact parameter checks also report field names that are missing, unexpected, value-mismatched or type-mismatched for each allowed alternative; no parameter values are retained. Final-response assertions accept English and Spanish wording while keeping the exact action sequence and parameter assertions strict.

Before the first live run, verify the already-created Worker (do not create another Worker):

- `GET https://falco-studio-copilot.gtl-ai.workers.dev/health` returns HTTP 200;
- `status` is `ok`;
- `actionProtocolVersion` is `3`;
- Gemini is configured and a normal chat response succeeds.

Then run in an interactive terminal:

```bash
npm run falco:qa:live:v2
```

The test harness reports exact chat HTTP requests. It does not claim exact internal Gemini calls or token usage because the Worker response does not expose those measurements.

## Safety

- No credentials are stored in this package.
- No live model call occurs in contract, simulation, browser, or root `npm test` suites.
- Live reasoning returns synthetic action results and never calls Studio handlers.
- Operational UI/handler tests remain separate from the live reasoning benchmark.
- Production live evaluation is an explicit opt-in and is not part of deterministic QA.

### Semantic UI navigation

`studio.ui.navigate_to` is a local-only action. Browser tests verify cross-workspace navigation, semantic anchor resolution, nested scrolling, conditional fallbacks, collapsed panels and ambiguity handling. It never starts a qualification run or performs a data operation.

## Alternative assertions (Factory 1.12.34 / Release AL)

Canonical workflow steps may use `paramsAnyOf` instead of `params` to enumerate 2–8 exact action-parameter objects. Every alternative must validate against the registered action manifest; fixtures and live evaluations must match one complete alternative. `liveEvaluation.anyOf` accepts OR groups of `replyMustMatch` patterns with optional `replyMustNotMatch` patterns. Existing top-level assertions remain mandatory. See [Alternative assertions](../../../docs/qa/ALTERNATIVE_ASSERTIONS.md).
