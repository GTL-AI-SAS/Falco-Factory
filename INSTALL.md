# Install or upgrade Falco Factory Studio

## Fresh installation

1. Extract the entire ZIP into its own folder. Keep `Falco Studio.exe`, `main.cmd`, `package.json` and all source directories together.
2. Install Node.js 22.12.0 or newer, if needed.
3. On Windows, open `Falco Studio.exe` or `main.cmd`. The launcher installs dependencies when required. For manual installation, run `npm ci` and then `npm run falco:ui` from the root.
4. Open Studio and verify the intended Cloudflare connection and account. Do not deploy simply to test an installation.

## Upgrade from a previous installation

The domain-based cleanup moves internal backend and test modules. If you have custom scripts importing Factory internals, see [the migration map](docs/DOMAIN_PATH_MIGRATION.md). This cleanup is distributed as a **complete source archive**, not an overlay patch. Extract into a fresh sibling directory: extracting on top of the old tree would leave the obsolete files in place.

1. Close Studio and ensure no Factory operations are running. Keep the existing installation untouched as a rollback copy.
2. Back up your private local state separately: `.generated/`, `.falco-connections.json`, `.falco-operations/`, `.falco-test-lab/`, local project files and any local environment configuration. Never share that backup. On the same machine and Windows user, copy the necessary state to the new root only after reviewing it. Do not copy `node_modules/`, `dist/` or stale launcher shortcuts; leave Wrangler credentials in their existing secure OS-managed storage.
3. Install dependencies in the new directory (`npm ci`). If local projects or recovery records refer to absolute paths, review them and verify Studio resolves the new location before performing writes. Retain the old copy until all projects and connections are confirmed.
4. Open the new Studio, verify the local project inventory and account assignment for each relevant project. If a local project folder was deleted, select the exact remote Worker in Manage → Load Worker; supported Factory-managed Falcos can be reconstructed from verified Cloudflare settings/content. This is read-only against Cloudflare and does not deploy. Secrets must be re-entered if absent, and arbitrary custom runtime edits cannot be reconstructed. Verify the existing `falco-studio-copilot`, not a separate `-v2` Worker.
5. Run `npm run falco:qa:core:v2`. Install browser dependencies with `npx playwright install chromium` and run `npm run falco:qa:browser:v2` before real deployment testing.
6. Import the Spanish Examples candidate from `copilot/examples.es.json` via Manage → Examples only when ready; review persistence and settings. Do not automatically publish changes.

See the [remote project recovery guide](docs/architecture/REMOTE_PROJECT_RECOVERY.md), [repository cleanup map](docs/REPOSITORY_STRUCTURE.md), [connection guide](docs/guides/CLOUDFLARE_CONNECTIONS.md) and [fresh acceptance checklist](docs/copilot/status/COPILOT_MANUAL_ACCEPTANCE_2026-12-03.md). The historical patch instructions are retained under `docs/archive/legacy-patches/` for reference; they are not current install instructions.
