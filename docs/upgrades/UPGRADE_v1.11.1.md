# Upgrade to Falco Factory v1.11.1

1. Close Falco Studio and back up the repository and local project data.
2. Extract the complete v1.11.1 release into the repository root, preserving local project data and credentials.
3. Run `npm ci` if dependencies need to be installed or refreshed.
4. Run `npm test`.
5. Validate the per-Falco package:

   ```bash
   node falco-qa/cli.mjs validate --worker falco-studio-copilot
   node falco-qa/cli.mjs contract --worker falco-studio-copilot
   node falco-qa/cli.mjs simulate --worker falco-studio-copilot
   ```

6. To execute the browser suite, install Playwright's Chromium browser if it is not already present:

   ```bash
   npx playwright install chromium
   node falco-qa/cli.mjs browser --worker falco-studio-copilot
   ```

   Browser tests use a local Studio server and mocked chat responses. They do not call an AI provider or Cloudflare.

7. Review `falco-qa/falco-studio-copilot/use-cases.json`. Fifteen use cases are approved; the generation/deployment, local deletion and Test Lab start cases remain drafts intentionally.
8. Do not run `node falco-qa/cli.mjs live` unless you explicitly intend to run the separate gated live evaluation workflow against a configured staging/isolated target.

No Cloudflare Worker deployment is required for this Factory-only QA hardening update.
