# Falco Studio Copilot integration

This directory contains the local action contract and the configuration files prepared for the deployed Worker `falco-studio-copilot`.

- Public Worker chat endpoint: `https://falco-studio-copilot.gtl-ai.workers.dev/chat`
- Local action contract: `ACTIONS.json` / `actions.manifest.js`
- Deployed Worker configuration files: `ACTIONS.json`, `WORKER_KNOWLEDGE.md`, and `WORKER_INSTRUCTIONS.md`
- Action contract version: **v2.0**, 14 actions, 4,307 compact JSON bytes (the shared contract limit is 4,800 bytes).

The v2.0 action contract is a prepared update, not proof that the remote Worker has already been updated. Import `ACTIONS.json`, `WORKER_KNOWLEDGE.md`, and `WORKER_INSTRUCTIONS.md` into the **falco-studio-copilot** project's Manage fields and deploy that project to publish the new action catalog and prompt configuration.

The embedded Studio UI does not call the public Worker directly. It calls the token-protected same-origin `/api/copilot/chat` route; Studio forwards a bounded request to the fixed endpoint above. This avoids browser CORS preflight and keeps the local Studio token away from Cloudflare.

The local action controller executes only fixed registered handlers in `ui/copilot-actions.js`. The remote model cannot supply URLs, HTTP methods, headers, shell commands, file paths, credentials, or arbitrary scripts. Every action definition must have a matching local handler.
