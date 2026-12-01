# Falco Factory v1.9.3

## Stale local project detection

When a Cloudflare account is selected and its Worker inventory finishes loading, Falco Studio now compares the complete remote `falco-*` inventory with local Falco projects assigned to the same Cloudflare Account ID. A local project is considered stale only when its Worker name is absent from that complete inventory. Projects without a saved account ID and projects belonging to other accounts are not considered.

Stale projects are shown in a small confirmation dialog. The user can keep them or delete the local copies. Before deletion, the server performs a fresh Cloudflare discovery and revalidates every selected project. It refuses cleanup if the account changes, the Worker reappears, discovery is incomplete, a project is locked, or a recovery transaction is pending.

Cleanup deletes only local project source and embedded content, the project's local history/recovery files, and its operation records when no other local project with that Worker name remains. It never invokes Cloudflare Worker deletion and does not modify remote deployments, versions, KV namespaces, secrets or other Cloudflare resources.

Cloudflare discovery requests up to 1,000 scripts per page and exhausts all reported pages. If pagination cannot be verified, the inventory request fails and no stale-project dialog is shown.

## Interface cleanup

- Removed the FALCO cinematic video player and replay button from the left sidebar. The existing startup intro remains intact.
- Added dismiss controls to creation and management errors, Cloudflare inventory warnings, Test Lab warnings/errors, stale-cleanup errors and provider model-catalog error/warning statuses. Dismissing a message does not change the operation or its safety state.

## Validation

- Core suite: 267 passed, 0 failed, 1 skipped.
- Browser E2E test updated to verify the sidebar cleanup and confirmed stale-local deletion. It could not be executed in the authoring container because the Playwright Chromium executable is not installed; run `npm run test:browser` in CI or after installing the configured browser.
