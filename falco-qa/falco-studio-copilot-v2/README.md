# Falco Studio Copilot — QA package revision v2

**Actual Cloudflare Worker:** `falco-studio-copilot`  
**QA package directory/revision:** `falco-qa/falco-studio-copilot-v2/`  
**Action protocol:** v3  
**Provider:** Gemini  
**Manifest source:** `copilot/actions.manifest.js`, pinned from the supplied `falco-studio-copilot-frontend-kit` export  
**Canonical endpoint:** `https://falco-studio-copilot.gtl-ai.workers.dev/chat`

Important: `v2` is the local integration and QA-package revision, not a separate Worker name. The previous deployment named `falco-studio-copilot` was deleted; the new Worker was created in Studio under that same name. The active Factory UI proxy, action manifest, QA registry and live runner all target the recreated Worker. The previous QA package is archived under `falco-qa/archive/` and is not registered.

## Scope

- 14 actions from the supplied frontend-kit manifest.
- 18 stable canonical use cases (15 approved, 3 draft), with deterministic fixtures and live reasoning evaluations.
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

## Live Gemini reasoning benchmark

The 18-case suite sends real `/chat` requests to the recreated `falco-studio-copilot` Worker and uses synthetic action results. It tests model reasoning and workflow planning without executing any host action handler or Cloudflare mutation. Production use is limited to 60 chat HTTP requests, requires interactive exact-name and `PRODUCTION` confirmations, and never runs from `npm test` or `falco:qa:full`.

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
