# Falco Copilot — UI Intelligence v1

**Source baseline:** Falco Factory v1.12.33 (`GTL_AI_Falco_Factory_v1.12.33.zip`)
**Worker:** `falco-studio-copilot` (unchanged)
**Action protocol:** v3 (unchanged)
**Action count:** 15 (the original 14 plus `studio.ui.navigate_to`)

## Capability

Adds semantic in-app navigation to Falco Studio Copilot. The model proposes a bounded `target`, optional `scope`, and optional `expand` flag. The trusted local host resolves registered anchors, accessible labels, aliases and headings; switches between Create, Manage and Connections through Studio's existing navigation function; scrolls the nearest relevant container; and briefly highlights the destination.

The resolver never treats model input as a CSS selector, HTML, JavaScript, URL, shell command or arbitrary click. It fails closed on ambiguity, reports unavailable targets, and uses only declared visible fallbacks. It does not run tests, change form values, save configuration, invoke Cloudflare or perform business actions. Collapsed details are expanded only when the user explicitly asks.

## UI registry

`ui/index.html` marks destinations using:

- `data-falco-anchor` — stable anchor ID;
- `data-falco-nav-label` — canonical visible label;
- `data-falco-nav-aliases` — pipe-separated natural-language aliases;
- `data-falco-nav-fallback` — ordered fallback element IDs for conditionally hidden destinations.

The example `LIVE TEST OPERATIONS` is conditionally hidden when no live run is active. Falco navigates to Production Qualification, or Linked project if the Manage editor is unavailable, and explains why the exact monitor is not currently visible.

## Contract and configuration

- `copilot/actions.manifest.js`, `ACTIONS.json`, `ACTIONS_MANIFEST.json`, the QA manifest and host handlers are synchronized.
- The normalized 15-action manifest is **4,680 bytes**, below the existing 4,800-byte limit. No Worker runtime limit was increased.
- Existing 14 action IDs, parameter schemas, confirmation flags and result fields are preserved. Some action description strings were shortened to make room for the new action; their operational meanings are unchanged.
- `WORKER_INSTRUCTIONS.md`, `WORKER_KNOWLEDGE.md`, English/Spanish Examples and both qualification suites were updated.
- Examples: 95 across 19 use cases (15 approved, 4 draft); the UI navigation use case remains draft pending browser acceptance.
- Importable qualification suite: 35 live scenarios and 43 manual checks.

## Validation evidence

Environment: Node.js 22.16.0, Linux; source baseline: Factory v1.12.33.

- Full Factory suite (`npm test`): **668 total; 667 passed; 0 failed; 1 platform-gated Windows DPAPI skip**.
- `npm run check`: **PASS**, including full core suite, Copilot manifest check, QA package validation, contract **18/18**, handler **8/8**, deterministic simulation **19/19**, and English/Spanish Examples validation (**95 each**).
- Normalized action manifest: **15 actions / 4,680 bytes of 4,800**; original 14 action IDs, schemas, confirmation flags and result fields preserved.
- Focused semantic navigation unit tests: **11/11 passed**.
- Chromium navigation test: **1/1 passed**. The remaining **10/11** browser scenarios were skipped because Playwright is not installed in this build environment.
- QA validation: **PASS**, 15 actions, 19 use cases, zero uncovered actions, 19 fixtures. The new UI navigation use case remains draft pending full Windows Studio widget/browser acceptance.
- Historical Live AI checkpoints are intentionally invalidated by the action-manifest and qualification-suite change; the regression test confirms they fail closed rather than mixing old and new scenario outcomes.
- Actual Windows DPAPI behavior, full Playwright/Windows Studio acceptance and real-provider Live AI qualification were not run in this Linux build environment.

## Installation note

This patch is rebased and verified against the **v1.12.33** source archive. Apply it to a clean v1.12.33 source tree (or merge it into a branch that has been reviewed against that exact baseline). Do not apply the older v1.12.30 patch. Preserve private local state separately. See the bundle README for the exact safe installation sequence.

## Deployment boundary

No Cloudflare Worker was created, deleted, modified or deployed. No remote Copilot configuration was imported. The patch and `falco_configuration` folder are local artifacts. Import the updated configuration into the existing `falco-studio-copilot` project and perform local browser acceptance before any separately authorized deployment.
