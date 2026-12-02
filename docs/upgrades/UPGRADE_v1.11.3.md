# Upgrade to Falco Factory v1.11.3

1. Close Falco Studio.
2. Back up the repository and local project data (`.generated/`, `.falco-operations/`, `.falco-connections.json`, `.falco-test-lab/`).
3. Extract the complete v1.11.3 release ZIP into the Factory repository root. Preserve local project/runtime data.
4. Run `npm test`.
5. Run `npm run falco:check-actions`.
6. Run `node falco-qa/cli.mjs validate --worker falco-studio-copilot`.
7. Review the draft product scope with `node falco-qa/cli.mjs product --worker falco-studio-copilot` and read `docs/FALCO_STUDIO_COPILOT_PRODUCT_SPEC_v1.0.md`.
8. Restart Studio.

## Important

- `copilot/actions.manifest.js` is now the single canonical action source. Do not hand-edit `ACTIONS_MANIFEST.json` or `ACTIONS.json`.
- The existing Copilot product spec and discovery catalog are drafts. They do not authorize implementation or deployment.
- No Cloudflare Worker is deployed or modified by this upgrade.
- Live evaluations remain explicitly gated and are not run by `npm test`.
