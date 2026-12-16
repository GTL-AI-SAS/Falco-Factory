# Falco Factory v1.12.20 — Release X

**Release type:** Runtime compatibility hotfix  
**Baseline:** v1.12.19 / Release W  
**Worker runtime target:** 1.14.0  
**Copilot action protocol:** unchanged (canonical 14 actions)  
**Cloudflare mutations during implementation:** none  
**Provider inference calls during implementation:** none

## Problem

Technical Qualification blocked the existing `falco-studio-copilot` candidate because three runtime files differed from the current canonical template. The exact local fingerprints were not present in the safe runtime-upgrade allowlist, so the existing upgrader correctly refused to overwrite them as unknown source.

Review of the supplied line diffs established that the local files were pre-quota-classification versions of the three canonical modules. The current template additions provide bounded provider-error classification and sanitized quota diagnostics; the supplied diffs showed the expected older-to-current changes in these modules.

## Fix

- Added the three exact SHA-256 fingerprints reported by the owner to the per-file historical runtime allowlist:
  - `src/index.mjs`: `f496ee45e25e55125c483b2cf5136c39caf927ab342218342b847f426c6c12eb`
  - `src/providers/orchestrator.mjs`: `27c0d997a59008483ea42576e186154e02497e008da937ebce01c5a9500bcac6`
  - `src/providers/shared.mjs`: `c1fb1498eecb0b64bd31c03edae46a2168f2be7308fbcf01ce55fdd1fdf548ee`
- Recognition remains exact-hash, file-specific and fail-closed. No substring or fuzzy matching was introduced.
- The safe runtime upgrade still backs up previous source, revalidates all planned hashes before writing, updates only recognized modules and refreshes the runtime manifest.
- Technical Qualification now reports the exact mismatching runtime file instead of a generic message.
- Added tests for the three exact fingerprints, wrong-file/unknown-hash rejection and actionable mismatch diagnostics.

## Important operation boundary

The existing Studio **Manage → Upgrade runtime** operation continues to apply the local runtime update and then deploy the Worker. This release does not change that behavior. Operators must not use that action when only a local qualification repair is intended. Use `npm run falco:runtime:repair-local` to preview the exact local plan, then `npm run falco:runtime:repair-local -- --apply` to apply it. The script invokes the same backup-protected planner/apply functions without importing a Cloudflare client or deployment code. See `docs/guides/LOCAL_RUNTIME_REPAIR_1.12.20.md`.

## Validation

See `IMPLEMENTATION_REPORT_1.12.20.md` for exact test results, package integrity and remaining Windows/browser acceptance requirements.

## Requalification

A local runtime update changes the candidate artifact hash and invalidates prior qualification evidence. Rerun Technical Qualification and all subsequent gates against the new artifact. This release does not mark the Copilot production-ready and does not authorize deployment.
