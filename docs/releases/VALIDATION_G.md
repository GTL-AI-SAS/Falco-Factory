# Release G / Factory 1.12.3 — Validation report

**Factory version:** 1.12.3  
**Baseline:** 1.12.2 / Release F remote project rehydration  
**Scope:** bounded process diagnostics, credential redaction, local no-deploy bundle validation, Create/Manage diagnostics UI and retained operation diagnostics.

## Automated regression

| Suite | Result |
|---|---:|
| `npm test` | 486 passed / 0 failed / 1 skipped (487 total) |
| Wrangler dry-run diagnostic capture | Passed |
| Credential redaction | Passed |
| Token-protected diagnostics endpoint | Passed |
| Operation-history diagnostic persistence | Passed |
| Create/Manage diagnostics UI contract | Passed |
| Local bundle validation avoids Cloudflare preflight/deploy | Passed |
| Copilot action manifest | 14 actions synchronized |
| Original Examples library | 90/90 validated |
| Spanish Examples library | 90/90 validated |
| Copilot QA contract | 18/18 |
| Copilot QA handlers | 7/7 |
| Copilot workflow simulations | 18/18 |
| Release ZIP integrity | Passed |

The single skipped automated test is environment-dependent. Browser E2E was not run because Playwright dependencies were not installed in the build environment. Native Windows executable behavior was not re-tested.

## Safety verification

- `Validate local bundle · no deploy` uses Wrangler `--dry-run` and does not invoke managed Cloudflare preflight or deployment.
- Raw diagnostic output is served only through a local-token-protected endpoint.
- Ordinary job polling exposes only a `hasDiagnostics` flag.
- Credential redaction and output bounds are covered by tests.
- No Cloudflare Worker was deployed, updated, deleted or otherwise modified during this release work.

## Known limitation

The specific `falco-studio-copilot` runtime-upgrade failure has not yet been diagnosed. Release G adds the observability and no-deploy validation needed to capture its exact local Wrangler output on the next run.
