# Release H — Validation report

**Factory version:** 1.12.4  
**Baseline:** 1.12.3 / Release G in-app diagnostics  
**Scope:** Cloudflare Workers Settings API → Wrangler v4 configuration normalization during remote recovery and refresh.

## Automated regression

| Suite | Result |
|---|---:|
| `npm test` | 489 passed / 0 failed / 1 skipped (490 total) |
| Remote recovery + project refresh + CLI targeted suites | 34 passed / 0 failed |
| Placement API union normalization | Passed |
| Recovery maps targeted placement to `mode: "targeted"` | Passed |
| Refresh repairs an existing legacy recovered project | Passed |
| Smart placement preserved | Passed |
| Targeted region / hostname / host / target mapping | Passed |
| Invalid or ambiguous placement fails closed | Passed |
| Obsolete `usage_model` omitted during recovery and refresh | Passed |
| Copilot action manifest | 14 actions synchronized |
| Original Examples library | 90/90 validated |
| Spanish Examples library | 90/90 validated |
| QA contract | 18/18 |
| QA handlers | 7/7 |
| QA workflow simulations | 18/18 |

The single skipped test is environment-dependent. Browser E2E and native Windows executable execution were not performed in this build environment.

## Safety verification

- Project refresh remains a read-only Cloudflare operation and writes only normalized local project files.
- Remote recovery remains read-only against Cloudflare.
- Ambiguous/unsupported placement settings fail before local project mutation.
- `usage_model` is omitted because it is deprecated/no-op and rejected by Wrangler v4.
- No Cloudflare Worker was deployed, updated, deleted or otherwise modified during release validation.

## Live acceptance still required

Install v1.12.4, open the existing `falco-studio-copilot` local project in Manage (which refreshes deployed settings), then run **Validate local bundle · no deploy**. The original live project's build should be rechecked before authorizing any deployment.
