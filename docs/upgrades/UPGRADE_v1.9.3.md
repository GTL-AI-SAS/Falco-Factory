# Upgrade to Falco Factory v1.9.3

1. Close Falco Studio.
2. Back up the repository folder, especially `.generated/` and `.falco-operations/`.
3. Extract the v1.9.3 patch into the repository root alongside `package.json`, allowing the included source files to be replaced.
4. Restart Studio using `main.cmd` or `Falco Studio.exe`. No dependency reinstall is required.
5. Open Manage Workers and load/refresh the intended Cloudflare account. If local Falco projects are missing from that account, review the confirmation dialog. Choose **Keep local projects** to preserve them, or **Delete local copies** to remove only those local folders.

## Safety behavior

- Stale detection is scoped to the exact Cloudflare Account ID stored in each local project. Projects with no saved account ID or assigned to another account are skipped.
- The inventory must be fully retrieved. If Cloudflare discovery or pagination fails, cleanup is disabled.
- The server rechecks Cloudflare immediately before deleting local data. If a Worker has reappeared, the entire cleanup request is refused.
- Local projects with an active lock or unfinished recovery transaction cannot be removed by this feature. Recover or finish the interrupted operation first.
- No remote Worker, deployment version, KV namespace, secret or other Cloudflare resource is deleted or modified.

The startup cinematic remains; only the redundant video player/replay card in the left sidebar is removed.

Run `npm test` for core validation. Run `npm run test:browser` in GitHub Actions or on a machine with the Playwright Chromium executable installed.
