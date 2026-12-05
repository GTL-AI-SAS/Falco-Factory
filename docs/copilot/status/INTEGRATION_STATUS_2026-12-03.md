# Falco Studio Copilot — integration status

**Date:** 3 December 2026  
**Factory source:** v1.12.1  
**Worker identity:** `falco-studio-copilot`  
**Worker runtime target:** 1.12.0  
**Action protocol:** v3  
**Manual acceptance:** 0/24

## Input and configuration fingerprints

- Current Factory archive SHA-256: `7e21b5ae5690243c4e982a98e23c81910d161325a156ad5ab49aa2488f4221a2`.
- Frontend-kit archive SHA-256: `d2e67abcc8671da44ca396c0c251758aa48f93547194e3888b02d48a88c4c85e`.
- Corrected local Knowledge SHA-256: `a78e4404f918984bfdf8df04302d4252ec25da8ee3e2fe31dc09e73995cd5a0a`.
- Local Instructions SHA-256: `e3b32839d68cc601645e2822f76f497c866a1e8ef1438683e53cccc54b03e565`.
- Action manifest fingerprint: `b501d7d8e86e91bd88eb86cb4598e0f3e9ecf51fc65b66e778fd5cb89ca375a9`.
- Normalized 14-action manifest size: 4,754 bytes (below the 4,800-byte limit).

## Local implementation completed

- Reconciled all 14 canonical action descriptions with the supplied Spanish frontend-kit export. Action IDs, parameter schemas, enum values, confirmation flags and result fields were preserved.
- Regenerated `copilot/ACTIONS.json` and `copilot/ACTIONS_MANIFEST.json`.
- Updated the active QA action snapshot and fingerprint to `b501d7d8e86e91bd88eb86cb4598e0f3e9ecf51fc65b66e778fd5cb89ca375a9`.
- Synchronized the exact supplied Spanish `WORKER_INSTRUCTIONS.md` and `WORKER_KNOWLEDGE.md` into the local Factory references. Corrected the Knowledge identity paragraph so it names `falco-studio-copilot`; `v2` is only a configuration/integration revision label.
- Localized the embedded Copilot UI, confirmation text, workflow status and accessibility labels in Spanish.
- Kept the authenticated same-origin `/api/copilot/chat` proxy, fixed Worker endpoint, 28-second client timeout, 120-second action timeout, protocol v3 and five-step workflow limit.
- Preserved all 18 QA use cases, their order and status, the existing simulation fixtures, and the three draft mutation workflows. No draft was approved.
- Documented the separate 90-example library and its mixed English/Spanish content. It has not been imported or enabled in the recreated Worker.

## Validation evidence

| Check | Result |
|---|---|
| JavaScript syntax checks | Pass |
| `npm test` | 439 passed, 0 failed, 1 skipped (440 total; the skipped native-launcher test is Windows-specific) |
| `npm run falco:check-actions` | Pass; 14 actions; fingerprint above |
| `npm run falco:check-examples` | Pass; 90 examples across 18 use cases; 15 approved and 3 draft |
| QA package validation | Pass; 14 actions, 18 use cases, 0 uncovered actions |
| QA contract suite | 18/18 passed |
| QA handler suite | 6/6 passed |
| QA simulation suite | 18/18 passed |
| Browser E2E | Not verified: all 8 tests skipped because Playwright is not installed |
| Live provider evaluation in this pass | Not run |
| Cloudflare deployment / live `/health` | Not verified; no deployment performed |
| Manual acceptance | 0/24 |

`npm ci` could not complete in this environment: the install timed out while reaching the npm registry, and offline installation reported a missing cached package. The browser suite was still invoked and correctly refused to report a pass when all eight tests were skipped.

Generated QA evidence in `falco-qa/archive/reports/falco-studio-copilot-v2/`:
- Contract: `2026-12-03T17-26-49-902Z-contract-fa614416.json` (18/18).
- Handler: `2026-12-03T17-26-50-107Z-handler-4f1277e2.json` (6/6).
- Simulation: `2026-12-03T17-26-50-365Z-simulate-8b58f552.json` (18/18).
- Browser: `2026-12-03T17-22-36-400Z-browser-34008ef3.json` (8 skipped; no browser pass).

The `/health` URL could not be reached from this environment, and no Cloudflare/Studio deployment connector is available here. Do not infer deployment, runtime version, provider credentials, fallback configuration or live Worker settings from the local source archive.

## Configuration and Examples boundaries

- The local Spanish Knowledge and Instructions copies are synchronized. The actual remote Worker export has not been fetched in this pass; compare it in Studio before publishing.
- The Spanish action descriptions match the supplied frontend-kit export. If the actual deployed Worker export differs, treat that export as authoritative and reconcile it explicitly.
- `copilot/examples.json` contains 90 mixed-language synthetic demonstrations. The source defaults (`enabled: true`, `maxRetrieved: 3`, `contextBudgetTokens: 2000`) do not prove that the remote Worker has imported or enabled them. Ask the owner whether to import the library as-is or prepare a Spanish-localized library first.
- `.falco-connections.json`, Wrangler credentials, provider keys, `.env`, `.dev.vars` and local state must not be included in a shareable source ZIP.

## Required next steps

1. On the user's Windows machine or another network-enabled development environment, install dependencies with `npm ci`, install Chromium with `npx playwright install chromium`, and run `npm run falco:qa:browser:v2`.
2. In Falco Studio, inspect the existing local project and exact selected Cloudflare Connection/Account for `falco-studio-copilot`. Do not create or rename a Worker.
3. Compare the actual remote Actions, Knowledge and Instructions export with the local copies. Verify the actual selected provider/model and key presence without displaying or copying secret values.
4. Inspect Manage → Examples. Ask before importing the mixed-language library or preparing a Spanish-localized version.
5. Deploy only through Studio's guarded operation with the exact account selected and explicit user confirmation. Then record the actual `/health` HTTP response and timestamp; expected runtime is 1.12.0 and action protocol 3.
6. Begin the 24 manual acceptance checks only when the user performs and confirms them. Keep the checklist at **0/24** until then.

No production verification or manual acceptance is claimed by this report.
