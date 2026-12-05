# Release F — Factory 1.12.2: Remote Falco project rehydration

## Summary

`Manage → Workers → Load Worker` can now materialize a new editable local Factory project when the deployed Falco exists in Cloudflare but its local `.generated/<worker>` directory has been deleted.

The loader still prefers an existing matching local source or a supported legacy installation. If no source exists, it uses the remote project rehydration path.

## What is restored

- Exact Worker/account/connection identity.
- Business, provider, model, origins and supported runtime settings.
- Client Actions from the deployed `CLIENT_ACTIONS_JSON` binding.
- Embedded Knowledge from verified static literals or KV Knowledge from the active namespace revision.
- Examples from the deployed static library and its checksum.
- Fallback configuration, rate limit, budget, observability and supported bindings.
- The live remote deployment baseline, so subsequent guarded updates can detect drift.

## Architecture and safeguards

- `lib/cloudflare/worker-lifecycle.mjs` invokes remote reconstruction only after bounded local and legacy source discovery fails.
- `lib/projects/project-refresh.mjs` reads and validates remote settings/content, generates the local project from the official Factory runtime template, validates the generated files and records the remote baseline.
- No downloaded Worker code is executed.
- Cloudflare operations during Load are GET/read-only. No deployment, update, deletion, secret write or KV write occurs.
- New generated deployments include non-secret `FALCO_FACTORY_VERSION`, `FALCO_RUNTIME_VERSION` and `FALCO_RUNTIME_MANIFEST_SHA` bindings for future source-integrity checks.
- Same-version runtime fingerprint mismatch, unknown/newer runtime, unsupported non-secret bindings, invalid content/checksum, split deployment or uncertain remote state fails closed.
- Secret values are never exported. Presence metadata is recorded; if the primary provider secret is absent, managed updates require the user to enter it locally.
- Older runtime deployments may be materialized with the current official template and an explicit runtime-upgrade warning. Legacy Workers without a fingerprint are marked unverified for arbitrary custom runtime edits.

This feature reconstructs supported Factory-managed configuration/content, not byte-for-byte arbitrary source. Custom code edits and secret values cannot be recovered from a deployed Worker alone.

## Validation

Focused tests cover remote reconstruction, embedded and KV Knowledge, Actions, Examples checksum, remote baseline, secret presence, runtime fingerprint, unsupported bindings, existing-project protection, Load Worker API and Copilot reporting.

No Cloudflare deployment or production Worker mutation is part of this release. Browser E2E and a real disposable-Worker recovery test remain separate manual validation steps.
