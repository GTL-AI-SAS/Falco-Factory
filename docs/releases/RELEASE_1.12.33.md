# Release AK — Falco Factory 1.12.33

## Exact, backup-protected migration of the 1.12.31 Copilot runtime

Release AK repairs the Factory migration gap exposed after upgrading to 1.12.32. The Live AI reliability release changed two generated Worker provider modules, but the runtime upgrade allowlist and local-only Copilot repair command did not recognize the exact 1.12.31 source pair. The Technical Gate correctly rejected the older source; this release makes the reviewed migration available without weakening verification.

### Runtime migration

- Adds the exact Factory 1.12.31 SHA-256 fingerprint for `src/providers/orchestrator.mjs` (`dc6a3d85…e264b644`).
- Adds the exact Factory 1.12.31 SHA-256 fingerprint for `src/providers/shared.mjs` (`f972a300…ace26b8`).
- Requires those two files to match together as the `factory-1.12.31-provider-runtime` repair profile. Individually recognized but mixed source files are not accepted by the local repair.
- Retains the previously reviewed `legacy-pre-quota-three-file` profile.
- Updates `falco:runtime:repair-local` to preview or apply either exact profile. Apply creates a local recovery backup, updates only approved runtime files, refreshes `.falco-runtime.json` and calls strict `verifyKnownRuntime()`.
- Improves Manage runtime-status diagnostics so unknown/customized source errors are visible instead of being collapsed into a generic old-version message.

### Technical Gate and production safety

- `verifyKnownRuntime()` remains strict and continues to compare every managed runtime module against the current canonical template.
- No automatic migration is performed by Technical Qualification.
- The local-only repair imports no Cloudflare client or deployment code and reports zero Cloudflare/deployment calls.
- Customized, mixed, missing or unknown source remains blocked. No provider timeout, suite requirement, skip policy or production-readiness condition is relaxed.
- The candidate artifact hash changes after migration. Qualification evidence must be refreshed and Technical Qualification rerun before Live AI qualification.

### Validation

- Full Factory suite: **659 total; 658 passed; 0 failed; 1 platform-gated Windows skip**.
- `npm run check`: **PASS**, including Copilot validation, contract (18/18), handler (7/7), simulation (18/18) and both 90-example libraries.
- The 1.12.31-to-1.12.33 migration is covered by a fixture-based integration test that verifies both source fingerprints, the recovery backup, refreshed runtime manifest and strict template verification.
- ZIP integrity and release packaging: **PASS**.
- Browser E2E, actual Windows DPAPI and real-provider Live AI acceptance were not run in this Linux build environment.

See [the implementation report](IMPLEMENTATION_REPORT_1.12.33.md) for exact test commands and results.

### Upgrade

Extract the complete 1.12.33 archive into a fresh sibling directory and preserve the previous installation. Copy the private `.generated/falco-studio-copilot` project into the new Factory root, then follow the [local-only runtime repair guide](../guides/LOCAL_RUNTIME_REPAIR_1.12.33.md). Do not use **Manage → Upgrade runtime & deploy** when the objective is only to repair the local qualification candidate.

The Worker runtime target remains **1.14.0** and the Copilot action protocol remains **v3** with the canonical 14-action contract. No remote Worker was deployed as part of this release.
