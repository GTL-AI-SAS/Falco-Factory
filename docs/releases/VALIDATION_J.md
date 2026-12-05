# Release J validation — Factory 1.12.6

**Date:** 4 December 2026  
**Source baseline:** supplied `GTL_AI_Falco_Factory_v1.12.4.zip`, SHA-256 `715c2a2c8e72d133737ca581222b51f7d8b9846b05dc327a06836d533a372022`  
**Node:** v22.16.0 (meets the declared `>=22.12.0` requirement)  
**OS:** Linux container; not Windows 11  
**Worker runtime source:** 1.13.0  
**Action protocol:** v3

## Automated results

| Command | Result |
|---|---:|
| `npm test` | 516 total; 515 passed, 0 failed, 1 skipped |
| `npm run check` | Passed; includes the complete test suite, action manifest check, QA validation/contract/handler/simulation and both Examples checks |
| `npm run falco:qa:fallback` | 28/28 passed |
| `npm run falco:qa:experiment:test` | 11/11 passed |
| QA package validation | Passed |
| QA contract | 18/18 passed |
| QA handlers | 7/7 passed |
| QA workflow simulations | 18/18 passed |
| Original Examples | 90/90 validated; 18 use cases |
| Spanish Examples | 90/90 validated; 18 use cases |

The active QA runner wrote local reports under `falco-qa/falco-studio-copilot-v2/reports/`. Those reports are generated QA evidence and are excluded from the shareable source archive.

## Release archive integrity

- `npm run release` produced `GTL_AI_Falco_Factory_v1.12.6.zip` with 542 entries.
- `unzip -t` reported no compressed-data errors.
- The final archive SHA-256 is provided with the delivered artifact so the value does not become self-referential inside the ZIP.
- The archive contains the Release J code, tests, notes and manual-acceptance snapshot. It excludes `.git`, `node_modules`, `.generated`, `.wrangler`, `.falco-connections.json`, `.falco-operations`, `.falco-test-lab`, `.env`/`.dev.vars`, `dist`, and the active QA report directories.
- Curated historical summary reports under `falco-qa/archive/` remain included as source-controlled provenance; the archive README labels them historical and non-executable. They contain no provider credentials, local tokens or real Cloudflare account IDs. Synthetic secret canaries in test source are intentional redaction fixtures, not credentials.

## Browser and native execution blockers

- `npm run falco:qa:browser:v2` ran its browser suite but all 10 tests were skipped because the Playwright package was unavailable in this environment. The QA runner correctly returned a non-pass result.
- `npm run test:browser`, `npm run test:launcher-browser`, `npm run test:connections-browser` and `npm run test:release` could not import Playwright (`node_modules/playwright/index.js` missing).
- The dependency could not be restored: the npm registry request failed with `EAI_AGAIN`. No browser E2E result is claimed.
- Chromium 144 is present on the Linux host, but a headless dump-DOM smoke attempt did not complete within the environment timeout. It is not counted as a browser pass.
- `Falco Studio.exe` was not executed; native Windows validation must run on Windows.
- The Wrangler CLI package was unavailable in the container. No Wrangler dry-run or live Cloudflare operation was attempted.

## Historical archived QA report review

The source archive contains 47 archived QA summary reports for the previous Copilot revision. Three archived production live-suite summaries recorded **0/18**, **1/18** and **6/18** passing scenarios (18, 26 and 36 chat requests respectively). The report files contain aggregate counts and run metadata, not the per-scenario prompts, model responses or complete action traces needed to diagnose each failure. This confirms that the historical live reasoning campaign was not accepted and that QA-02 cannot be closed from these summary files alone. Some historical browser summaries reached 8/8, but those are prior-build results, not Release J browser validation.

## Live and manual acceptance

- No live provider call, live Copilot reasoning campaign, Cloudflare deployment, remote Worker load/update/delete, secret write or KV write was performed.
- The 24-point manual acceptance campaign remains incomplete. Previous observations are preserved in the [December 4 manual acceptance snapshot](../copilot/status/COPILOT_MANUAL_ACCEPTANCE_2026-12-04.md). Release J automated tests do not count as manual acceptance.
- The deployed `falco-studio-copilot` Worker was last observed in the handoff at runtime 1.12.0 with action protocol 3 and fallback disabled. Release J does not change or upgrade that remote Worker.

## Conclusion

Release J passes the deterministic source, domain, action-contract, handler, workflow-simulation and Examples checks available in this container. Browser E2E, native Windows, live provider, live Cloudflare and the full manual acceptance campaign remain unverified and must not be represented as passed.
