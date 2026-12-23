# Install or upgrade Falco Factory Studio

## Fresh installation

1. Extract the entire ZIP into its own folder. Keep `Falco Studio.exe`, `main.cmd`, `package.json` and all source directories together.
2. Install Node.js 22.12.0 or newer, if needed.
3. On Windows, open `Falco Studio.exe` or `main.cmd`. The launcher installs dependencies when required. For manual installation, run `npm ci` and then `npm run falco:ui` from the root.
4. Open Studio and verify the intended Cloudflare connection and account. Do not deploy simply to test an installation.

## Upgrade from a previous installation

The domain-based cleanup moves internal backend and test modules. If you have custom scripts importing Factory internals, see [the migration map](docs/architecture/DOMAIN_PATH_MIGRATION.md). This cleanup is distributed as a **complete source archive**, not an overlay patch. Extract into a fresh sibling directory: extracting on top of the old tree would leave the obsolete files in place.

1. Close Studio and ensure no Factory operations are running. Keep the existing installation untouched as a rollback copy.
2. Back up your private local state separately: `.generated/`, `.falco-connections.json`, `.falco-operations/`, `.falco-test-lab/`, local project files and any local environment configuration. Never share that backup. On the same machine and Windows user, copy the necessary state to the new root only after reviewing it. Do not copy `node_modules/`, `dist/` or stale launcher shortcuts; leave Wrangler credentials in their existing secure OS-managed storage.
3. Install dependencies in the new directory (`npm ci`). If local projects or recovery records refer to absolute paths, review them and verify Studio resolves the new location before performing writes. Retain the old copy until all projects and connections are confirmed.
4. Open the new Studio, verify the local project inventory and account assignment for each relevant project. If a local project folder was deleted, select the exact remote Worker in Manage → Load Worker; supported Factory-managed Falcos can be reconstructed from verified Cloudflare settings/content. This is read-only against Cloudflare and does not deploy. Secrets must be re-entered if absent, and arbitrary custom runtime edits cannot be reconstructed. Verify the existing `falco-studio-copilot`, not a separate `-v2` Worker.
5. Run `npm run falco:qa:core:v2`. Install browser dependencies with `npx playwright install chromium` and run `npm run falco:qa:browser:v2` before real deployment testing.
6. If importing only the canonical authoring candidate, use `copilot/examples.es.json` via Manage → Examples. If importing the coordinated five-component release package, follow `falco_configuration/README.md` and use files from that package consistently; do not mix versions. Review persistence and settings. Do not automatically publish changes.

See the [remote project recovery guide](docs/architecture/REMOTE_PROJECT_RECOVERY.md), [repository cleanup map](docs/REPOSITORY_STRUCTURE.md), [connection guide](docs/guides/CLOUDFLARE_CONNECTIONS.md) and [fresh acceptance checklist](docs/copilot/status/COPILOT_MANUAL_ACCEPTANCE_2026-12-03.md). The historical patch instructions are retained under `docs/archive/legacy-patches/` for reference; they are not current install instructions.


## Live AI resume credentials and reliability (1.12.32)

On Windows, Live AI Qualification can optionally save the non-secret run configuration and protect provider credentials with current-user DPAPI. Enable “Remember this run configuration” when starting a full qualification. The credential vault is stored under the private `.falco-operations/qualification-runs/<project>/` directory; the checkpoint and exported reports never contain provider keys. A matching interrupted run can resume using the saved configuration without re-entering API keys. DPAPI credentials are bound to the Windows user profile and cannot be decrypted by another Windows account or on another machine. The vault is optional: if it is unavailable or was never saved, re-enter the same provider credentials and resume the verified checkpoint; a provider/model, Worker source, suite or schedule mismatch still fails closed. Secure credential persistence is currently Windows-only; other platforms can use process-environment credentials but cannot opt into this vault. Release 1.12.31 hardened the PowerShell subprocess lifecycle: stderr is drained, stdin is closed after the Base64 payload, execution is bounded and timed-out children are terminated. Release 1.12.32 makes local Live AI inference more tolerant (30-second primary, 15-second fallback and 90-second provider-chain deadline), moves fallback pacing outside the per-provider timeout, uses 5-second scenario / 1-second turn defaults, and adds two bounded retries for transient provider timeouts, transport errors and upstream-unavailable responses. Every real retry consumes the explicit provider HTTP request cap; HTTP 429 continues to require the provider’s explicit Retry-After. These extended timeout values are local Live QA settings only; deployed Worker production defaults are unchanged.


## Local-only Copilot runtime migration (1.12.33)

If Technical Qualification reports `Runtime differs from Factory template: src/providers/orchestrator.mjs` after moving from Factory 1.12.31 to 1.12.32, use the exact-fingerprint local repair in [LOCAL_RUNTIME_REPAIR_1.12.33.md](docs/guides/LOCAL_RUNTIME_REPAIR_1.12.33.md). It recognizes the paired 1.12.31 orchestrator/shared sources, creates a recovery backup and verifies the current template. It does not call Cloudflare, Wrangler, provider APIs or deploy a Worker. Do not use **Manage → Upgrade runtime & deploy** when the immediate goal is only to repair the local qualification candidate. Re-import the same qualification suite after repair because the candidate artifact hash changes, then rerun Technical Qualification.
