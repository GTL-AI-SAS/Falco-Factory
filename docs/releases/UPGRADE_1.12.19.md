# Upgrade and rollback — Falco Factory v1.12.19 / Release W

Release W changes the Studio Create/Edit presentation and operator guidance. It does not migrate Worker runtime source, project configuration schema, Copilot action protocol or deployed Cloudflare resources.

## Before upgrading

1. Close Studio and ensure no Factory jobs, qualification runs or Test Lab cleanup operations are active.
2. Keep the existing installation untouched as a rollback copy.
3. Back up private local state separately:
   - `.generated/` and local project folders;
   - `.falco-connections.json` and any other local connection metadata;
   - `.falco-operations/` qualification/job evidence;
   - `.falco-test-lab/` recovery metadata;
   - local `.env` / `.dev.vars` files, if any.
4. Keep Wrangler credentials in their existing secure OS-managed storage. Do not copy tokens or API keys into the release ZIP, chat, screenshots or reports.

## Install Release W

1. Extract `GTL_AI_Falco_Factory_v1.12.19.zip` into a fresh sibling directory. Do not extract over the old installation.
2. Install pinned dependencies with `npm ci` (or launch using the supported Windows launcher, which installs dependencies when needed).
3. Copy only the reviewed private local state into the new installation. Do not copy `node_modules/`, `dist/`, stale temporary files or old test output.
4. Launch `Falco Studio.exe` or `main.cmd` and confirm the Studio footer/about version is `1.12.19`.
5. Verify the local project inventory, project folders, connection profiles and exact account assignments before performing any operation.
6. Run `npm run check`. Install Playwright Chromium and run `npm run falco:qa:browser:v2` before treating the candidate as browser-qualified.
7. Complete the Create/Edit retest guide. Generate-only and read-only tests should precede any separately authorized remote operation.

## What is and is not changed

- Existing local project configuration and generated Worker runtime schemas remain compatible.
- No automatic Cloudflare migration, deploy, promotion, secret rotation, account reassignment or remote deletion occurs during upgrade.
- Create's welcome message is part of local project/frontend-kit configuration. Manage's Save welcome message writes local frontend settings only; re-export the frontend kit to apply it.
- Provider/fallback settings, content/CORS changes and welcome-message settings continue to use separate operations.
- Release V's Live AI pacing/checkpoint state is not promoted or reused as evidence for the new candidate; qualification evidence remains revision-bound.

## Rollback

1. Stop Studio and ensure no operation is still running.
2. Keep the Release W folder and its logs for diagnosis; do not overwrite it with the old release.
3. Restore the previous installation directory and its matching private local-state backup.
4. Reopen the previous release and verify project inventory, connection assignments and qualification records.
5. Do not attempt to roll back a Cloudflare Worker as part of a Studio UI rollback. Release W performs no remote changes by itself. Any separately authorized remote deployment/update must use its own exact-version rollback procedure.

## Stop conditions

Stop and preserve evidence if the new Studio shows a different project/account, a missing local project, a secret in logs/UI/export, an unknown remote outcome, or a version mismatch. Do not resolve these by deleting/recreating the deployed Copilot or by deploying to production.
