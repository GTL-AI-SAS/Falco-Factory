# Verify and integrate the recreated Falco Studio Copilot — QA package v2

The new Copilot has already been created through Falco Studio. Its actual Worker name is **`falco-studio-copilot`**, exactly the same name as the previous deployment, which was deleted before recreation. The `v2` label in this repository refers only to the new local integration and QA-package revision. **Do not create another Worker and do not use a `-v2` Worker name.**

## 1. Verify the existing Worker in Studio

1. Open Falco Studio and confirm the current Worker is `falco-studio-copilot`.
2. Confirm Gemini and the intended model are configured.
3. Confirm the 14 Actions from `copilot/ACTIONS.json` are integrated.
4. Apply `copilot/WORKER_INSTRUCTIONS.md` and `copilot/WORKER_KNOWLEDGE.md` to the existing recreated Worker if those exact contents have not already been applied.
5. Do not redeploy or overwrite the Worker merely to follow this checklist; first inspect its current state and identify any required changes.

Do not paste provider or Cloudflare credentials into chat, source files or QA fixtures.

## 2. Verify the deployed runtime

Check the health endpoint:

`https://falco-studio-copilot.gtl-ai.workers.dev/health`

It must return HTTP 200 with `status: "ok"`, `service: "falco"`, and `actionProtocolVersion: 3`. Also verify that a normal Gemini chat request works. If Studio reports a different endpoint, update `copilot/config.js`, `copilot/ACTIONS_MANIFEST.json`, `falco-qa/falco-studio-copilot-v2/actions-manifest.json`, and `falco-qa/falco-studio-copilot-v2/falco-spec.json` consistently, then run the action drift check and QA validation.

## 3. Run deterministic QA

From the Factory root:

```bash
npm test
npm run falco:check-actions
npm run falco:qa:validate:v2
npm run falco:qa:contract:v2
npm run falco:qa:handler:v2
npm run falco:qa:simulate:v2
npm run falco:qa:browser:v2
```

For browser E2E, install dependencies and Chromium first:

```bash
npm ci
npx playwright install chromium
```

The full non-live command is `npm run falco:qa:full`; it refuses to count an entirely skipped browser suite as complete.

## 4. Run the 18-case live Gemini benchmark

Only after the existing Worker's health/protocol check succeeds:

```bash
npm run falco:qa:live:v2
```

The CLI rechecks `/health`, requires typing the exact Worker name `falco-studio-copilot` and `PRODUCTION`, and caps the suite at 60 chat HTTP requests. It runs the 18 canonical reasoning cases using synthetic action results; it does not execute Studio handlers or Cloudflare mutations. Expected use is 44 chat HTTP requests. This is a real provider-usage test and may affect Worker logs/rate limits.

The supplemental clarification, safety and failure-recovery live tests are for a separately configured staging/isolated target. No staging/isolated target is currently configured.

## Historical package

The pre-recreation QA package is retained under `falco-qa/archive/` for historical comparison only. It is not registered or used by the active QA CLI. The actual recreated Worker and active QA package are explicitly mapped in `falco-qa/registry.json`.
