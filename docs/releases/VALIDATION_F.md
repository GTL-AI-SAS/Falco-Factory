# Release F / Factory 1.12.2 — Validation report

**Date:** 2026-12-04  
**Factory version:** 1.12.2  
**Worker runtime target:** 1.12.0  
**Scope:** Remote Falco project rehydration, runtime source consistency markers, Copilot guidance/Examples and Load Worker UI.

## Automated validation

| Validation | Result |
|---|---:|
| `npm run check` | PASS |
| Root Node test suite | 482 total · 481 passed · 0 failed · 1 skipped |
| `npm run test:remote-recovery` | 41 passed · 0 failed |
| Action manifest synchronization | PASS · 14 actions; IDs and parameter/result contracts retained |
| English Examples | PASS · 90 examples / 18 use cases |
| Spanish-first Examples | PASS · 90 examples / 18 use cases |
| Copilot QA package validation | PASS |
| Approved-use-case contract | 18/18 passed |
| Copilot host handlers | 7/7 passed |
| Workflow simulation | 18/18 passed |
| Release packaging | PASS |
| ZIP integrity | PASS · verified after packaging |

The remote recovery tests cover embedded and KV Knowledge, Actions, Examples checksum, selected account/profile, remote baseline, fallback configuration, provider/fallback secret-presence metadata, budget Durable Object, observability, runtime consistency marker, older/newer runtime handling, unsupported bindings/settings, local-folder collision protection, Load Worker API integration and Copilot messaging.

## Browser and platform validation limitations

- Browser E2E: **10 tests skipped** because Playwright is not installed in this execution environment. They are not counted as passing.
- `npm run test:release`: blocked by the missing Playwright package; native Windows launcher execution was not performed on this Linux environment.
- No real Cloudflare integration test was executed. Recovery tests use deterministic mocked Cloudflare responses.
- Manual acceptance checklist remains **0/24** pending real Studio operation.

## Cloudflare safety

No Cloudflare Worker was deployed, updated, deleted or otherwise modified during this work. The new Load Worker recovery path is implemented as Cloudflare read operations plus local file creation. A real recovery against a disposable Worker still requires explicit user authorization and a correctly scoped Cloudflare API token (Workers Scripts/Settings read; KV read when Knowledge mode is KV).

## Important recovery boundaries

- Supported Factory-managed Falcos can be reconstructed from verified deployed configuration/content using the official runtime template.
- Existing compatible local/legacy source is preferred and is not silently overwritten.
- Secret values cannot be retrieved; only secret-presence metadata is recorded. Missing primary provider credentials block managed updates until re-entered.
- Unknown bindings, unsupported deployment settings, unreadable KV, invalid Examples checksum, split/unknown deployment or newer/unrecognized runtime fail closed.
- Older runtimes are materialized using the current template with an upgrade warning.
- Legacy deployments without a runtime source consistency marker are marked unverified for arbitrary custom runtime edits.
- The runtime source consistency marker is non-secret metadata stamped by Factory, not a cryptographic signature; it does not independently detect a manual Cloudflare script edit that leaves the binding unchanged.
- This feature is Factory-managed project rehydration, not byte-for-byte recovery of arbitrary custom source or secret values.

## Live Copilot note

The local Factory action manifest, instructions, knowledge and Examples have been updated. The deployed `falco-studio-copilot` Worker was not redeployed. The Manage → Load Worker UI/backend feature is available in this Factory build; the live Copilot's prompt/configuration changes require a separate explicitly authorized deployment if desired.
