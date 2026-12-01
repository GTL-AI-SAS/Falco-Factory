# Falco Factory v1.10.4 — Deployment Success vs Verification State Patch

Direct source overlay for the v1.10.4 repository. This patch includes the previously delivered Account-first Create target and JSON Actions import/CORS diagnostics files, so those changes are preserved.

## What this fixes

### 1. Deployment and verification are now separate outcomes

Falco's deployment pipeline already waits for Wrangler to succeed and Cloudflare to confirm that the expected version is active before returning `status: deployed`.

Previously, if the subsequent HTTP health/CORS smoke check failed, `finishDeployment()` changed the whole job to `partial` and displayed:

> The Worker may be live, but verification failed.

That was misleading when Cloudflare had already confirmed the active version.

Now:
- Confirmed deployment remains `deployed` (or `updated` / `restored` for those operations).
- `partial` remains reserved for cases where deployment itself, active-version confirmation, required secret setup, or another deployment-stage operation is incomplete.
- Failed post-deployment verification is shown separately as `readiness: verification incomplete`.
- The deployment log retains a warning with the exact failed check.
- Studio uses the warning sound for incomplete verification, not the deployment-success sound.
- If Cloudflare confirmed the active version but Studio could not resolve the Worker URL, the deployment remains successful while endpoint verification is marked incomplete.

The patch also applies the same separation to KV publication: if Cloudflare confirms the KV revision but the later endpoint smoke check fails, the publication remains `updated`/`restored` and readiness is separately marked incomplete.

### 2. Better diagnosis for OPTIONS /chat returning 404

When `/health` succeeds but `OPTIONS /chat` returns 404, smoke verification now performs a safe `GET /chat` probe. The Falco runtime returns HTTP 405 with `Allow: POST, OPTIONS` for this request and does not invoke the AI provider.

This distinguishes:
- `/chat` route exists but its OPTIONS handling differs (GET 405);
- `/chat` itself is missing or routed elsewhere (GET 404).

The diagnostic also clarifies that `runtimeVersion: 1.10.1` is not a unique source-build identifier. It no longer overstates that the version label proves the exact deployed source revision.

### 3. Preserved previous UI fixes

This patch includes the previous Account-first Create target patch and the JSON Actions import / CORS diagnostics changes:
- Explicit account/profile target selection in Create.
- No silent CLOUDFLARE_ACCOUNT_ID fallback for Create deployments.
- Selected-account identity verification before generation/deployment.
- JSON imports for Actions, TXT/MD imports for Instructions and Knowledge.

## Install

1. Close Falco Studio.
2. Back up the repository.
3. Extract this ZIP into the Falco Factory repository root (the folder containing `package.json`) and allow replacement.
4. Restart Studio.

No dependency reinstall is required. Installing this patch does not deploy, update, or otherwise modify any Cloudflare Worker.

## Validation

- Full `npm test`: 308 tests, 307 passed, 1 skipped, 0 failed.
- Targeted UI + smoke tests: 34 passed, 0 failed.
- Syntax checks passed for `lib/ui-server.mjs`, `lib/smoke.mjs`, and `ui/app.js`.
- Live Cloudflare deployment and Windows browser E2E were not performed in the authoring environment.
