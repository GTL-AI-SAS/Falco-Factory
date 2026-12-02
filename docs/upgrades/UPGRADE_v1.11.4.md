# Upgrade to Falco Factory v1.11.4

1. Close Falco Studio.
2. Back up your repository and local project data, especially `.generated/`, `.falco-operations/`, `.falco-connections.json` and `.falco-test-lab/`.
3. Extract the complete v1.11.4 release ZIP into the Factory repository root (the folder containing `package.json`).
4. Preserve your local project data and connection configuration; the release ZIP intentionally does not contain them.
5. Run `npm test`.

This is a focused Windows compatibility patch for the product-spec QA test. It does not change Copilot's product scope, discovery catalog, action contract, local project data or deployed Cloudflare Workers. No dependency reinstall is required for this source-only change.
