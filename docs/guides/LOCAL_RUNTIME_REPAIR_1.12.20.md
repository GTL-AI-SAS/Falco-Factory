# Local-only runtime repair — Falco Factory v1.12.20

This procedure updates only the local `falco-studio-copilot` project source. It does **not** call Cloudflare, Wrangler, a provider API, or deploy a Worker.

## Why this exists

The reviewed candidate has three exact pre-quota-classification runtime fingerprints. Release X adds those exact hashes to the file-specific compatibility allowlist. The planner still refuses any unrecognized source or unexpected file change.

## Prerequisites

1. Extract Falco Factory v1.12.20 into a fresh sibling directory.
2. Copy the existing `.generated/falco-studio-copilot` project folder from the old Factory directory into the new Factory directory's `.generated` folder. Do not delete the old copy.
3. Keep the existing Factory installation and local project untouched until the new candidate is verified.
4. Install the pinned dependencies in the new Factory directory with `npm ci`. The repair command runs locally after installation.
5. Open PowerShell in the new Factory directory.

## Step 1 — Preview only

```powershell
npm run falco:runtime:repair-local
```

Expected result: `PLAN_READY`, with exactly these three files listed:

- `src/index.mjs`
- `src/providers/orchestrator.mjs`
- `src/providers/shared.mjs`

The script may additionally list `src/examples-data.mjs` only if that optional local file is absent. If any other file appears, or the exact three fingerprints are not recognized, stop. Do not use Manage → Upgrade runtime.

## Step 2 — Apply the local-only repair

After reviewing the preview, run:

```powershell
npm run falco:runtime:repair-local -- --apply
```

The script:

- Acquires the normal local project lock.
- Re-reads the project and recomputes the plan.
- Verifies all three exact old fingerprints again.
- Refuses unexpected file changes.
- Creates a local recovery backup before writing.
- Updates only the approved runtime files to the canonical v1.14.0 templates.
- Regenerates `.falco-runtime.json`.
- Runs the exact-template verification locally.

Expected result: `UPDATED_AND_VERIFIED_LOCALLY`, with the backup directory and updated file list.

## Step 3 — Re-run qualification

Run Provider Diagnostics, Runtime Diagnostics, Regression and Technical Qualification again. The candidate artifact hash changes, so previous qualification evidence is stale and must not be reused. Continue with Live AI Qualification only after Technical Qualification passes.

## Explicit safety boundary

Do **not** use Studio's **Manage → Upgrade runtime** button for this local-only repair. That existing operation applies the runtime update and then deploys the Worker. This guide's script intentionally has no Cloudflare or deployment client.

No production deployment is authorized by this procedure. A later deployment requires a separate explicit decision and the normal review/confirmation flow.
