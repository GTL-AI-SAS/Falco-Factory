# Falco Studio Copilot browser E2E

This package includes host-specific Playwright tests that start the actual local Falco Studio server and mount the actual Copilot widget. The `/chat` endpoint is replaced with deterministic action proposals/results; connection and Cloudflare reads use isolated local fixtures. No AI provider, production API, credential or Cloudflare write is contacted.

Covered journeys:

- Start in Cloudflare Connections, navigate to Create, then configure the requested Worker/provider.
- Start in Manage Workers, navigate to Create, then configure the requested Worker/provider.
- Start in Create and configure without redundant navigation.
- Cancel the configuration confirmation and prove that the form remains unchanged.

The assertions inspect the real Studio DOM and form state, verify protocol-v3 action/result continuation, and assert that generation, deployment, provider calls and unrelated API writes do not occur.

Run explicitly from the host project root:

```bash
npm ci
npx playwright install chromium
node falco-qa/cli.mjs browser --worker falco-studio-copilot
```

The QA runner executes only this directory when `falco qa browser` is explicitly requested. If Playwright or its browser binary is unavailable, the tests are marked skipped; skipped tests are not counted as passes.
