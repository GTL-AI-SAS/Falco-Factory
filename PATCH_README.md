# Falco Studio Copilot — Direct Overlay Patch

Applies the Copilot integration to the supplied Falco Factory v1.10.4 repository.

## Install
See [INSTALL_CONNECTION_RESOLUTION.md](INSTALL_CONNECTION_RESOLUTION.md) for the complete connection-resolution installation steps.

1. Close Falco Studio.
2. Back up the repository.
3. Extract this ZIP into the repository root (the folder containing `package.json`).
4. Allow the included files to be replaced.
5. Restart Studio with your existing launcher.

No dependency reinstall is required. No Cloudflare Worker deployment or account changes are performed by installing this patch.

## What it adds
- Dark/mint embedded Falco Studio Copilot widget and left-sidebar shortcut.
- The exact 13-action manifest exported from the supplied `falco-studio-copilot-frontend-kit.zip`.
- Deterministic local handlers for all 13 actions.
- Token-protected same-origin `/api/copilot/chat` proxy to the fixed public Copilot Worker endpoint.
- Confirmation UI for deployment, update, local deletion, remote Worker load, and Test Lab creation.
- Current non-secret Studio context supplied to the assistant for better targeting, including the active Create, Cloudflare Workers, and Connections panel targets.
- A central Cloudflare connection resolver that maps friendly names to existing Wrangler profiles, verifies account access, auto-selects unique matches, and safely asks for disambiguation when needed.
- Verified account identifiers surfaced by `studio.connections.list` without returning OAuth tokens or API secrets.
- Copy-ready deployed-Worker instruction update in `copilot/CONNECTION_RESOLUTION_INSTRUCTIONS.md`.
- Tests and integration documentation.

## Important
- Browser chat uses the same-origin local proxy, not a direct browser request to the Cloudflare Worker. This avoids the existing `/chat` CORS preflight issue.
- Stored Wrangler credentials and provider keys are not attached to chat requests.
- Provider keys entered in Create are sent only to the authenticated local Studio job API and are never included in action results.
- Remote Worker deletion and arbitrary HTTP/shell/filesystem actions are not exposed.
- Test Lab Copilot action requires `FALCO_TEST_LAB_API_KEY` to be configured in the Studio process.

## Validation
- `npm test`: 332 tests, 331 passed, 1 skipped, 0 failed.
- Syntax checks passed for the modified app, Copilot handler, and Copilot test modules.
- Browser E2E was not run in the authoring environment. Run `npm run test:browser` on a machine with the repository's pinned Playwright package and browser binaries installed.
- The deployed `falco-studio-copilot` Worker's Instructions/Knowledge are not changed by this local patch. Apply the copy-ready block in `copilot/CONNECTION_RESOLUTION_INSTRUCTIONS.md` to complete the model-side instruction update.
