# Falco Studio Copilot — live QA implementation (package revision v2)

The active reasoning benchmark targets the recreated Worker `falco-studio-copilot`. Its canonical endpoint is `https://falco-studio-copilot.gtl-ai.workers.dev/chat`; verify the actual deployed endpoint in Studio before running. The Worker must return HTTP 200 from `/health` with `status: "ok"`, `service: "falco"`, and `actionProtocolVersion: 3`. The QA CLI enforces this preflight before sending any model request.

The 18-case production suite uses the deployed Worker and its real Gemini model but supplies synthetic action results from the v2 QA-package fixtures. It validates model reasoning, action selection, parameter extraction, confirmation boundaries, sequential workflow decisions and completion language. It never calls Studio host handlers, Cloudflare APIs, deployment, deletion, import or Test Lab operations.

Production execution is opt-in only:

```bash
npm run falco:qa:live:v2
```

The CLI requires `--confirm-live`, `--allow-production`, an interactive terminal, the exact Worker name `falco-studio-copilot` and the phrase `PRODUCTION`. The suite is restricted to the 18-case `use-cases` run and 60 chat HTTP requests maximum. Expected use is 44 chat HTTP requests; no automatic retries occur. Reports record chat HTTP request counts only, not internal Gemini calls or token usage.

Supplemental live tests for clarification, unsupported operations, failure interpretation and smoke behavior are available for a separately configured staging/isolated target. No such target is currently configured. The previous QA package is archived for historical comparison; the previous Worker deployment was deleted before recreation under the same name.
