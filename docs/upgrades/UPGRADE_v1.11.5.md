# Upgrade to Falco Factory v1.11.5

1. Close Falco Studio.
2. Back up your repository and local runtime data.
3. Extract the v1.11.5 release ZIP into the repository root.
4. Run `npm test`.
5. Run `npm run falco:check-actions`.
6. Run `node falco-qa/cli.mjs validate --worker falco-studio-copilot`.

## Optional: production reasoning benchmark

Before running, open `https://falco-studio-copilot.gtl-ai.workers.dev/health` and verify `status: "ok"` and `actionProtocolVersion: 3`. If the protocol version is absent or not 3, stop; the deployed Worker runtime must be updated through the normal deployment workflow first.

From an interactive terminal, run:

```bash
node falco-qa/cli.mjs live --worker falco-studio-copilot --target production --suite use-cases --max-requests 60 --confirm-live --allow-production
```

The CLI requires typing `falco-studio-copilot` and then `PRODUCTION`. The suite performs real model requests but supplies synthetic action results; it does not execute Studio handlers or Cloudflare mutations. Expected usage is 44 chat HTTP requests; the enforced ceiling is 60.

No Cloudflare Worker is deployed by this upgrade.
