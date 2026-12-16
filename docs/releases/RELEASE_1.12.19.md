# Falco Factory v1.12.19 — Release W

**Release type:** Studio UX and operator-workflow redesign  
**Baseline:** v1.12.18 / Release V  
**Worker runtime:** unchanged (source target 1.14.0)  
**Copilot action protocol:** unchanged (v3, canonical 14 actions)  
**Cloudflare mutations during implementation:** none  
**Provider inference calls during implementation:** none

## Summary

Release W turns Create and Edit/Manage into one coherent configuration experience. The underlying capabilities and safety boundaries remain in place; the work is primarily information architecture, guidance, state visibility and responsive layout.

## What changed

### Create

- Reorganized into five guided areas: **Identity & deployment target**, **AI models & reliability**, **Agent behavior & knowledge**, **Actions & client experience**, and **Review & next step**.
- Moved exact Cloudflare profile/account selection beside Worker identity so the target is visible before review.
- Added a persistent context strip showing Worker name, selected model, Cloudflare target and build readiness.
- Grouped shared content and token/capacity meters with Behavior & knowledge.
- Moved the configurable frontend welcome message into Actions & client experience and added a live preview.
- Moved Create observability configuration into AI & reliability.
- Replaced ambiguous launch controls with distinct **Preview plan (read-only)**, **Generate files (local only)** and **Deploy to Cloudflare (remote write / confirmation)** choices.
- Added step readiness labels without turning the whole form into a restrictive wizard. Operators can still jump directly to any section.

### Edit / Manage

- Reorganized the existing controls into the same five configuration areas.
- Grouped origins under Identity & target; provider/fallback/budget/telemetry under AI & reliability; storage, Instructions, FAQ, Knowledge sections and capacity under Behavior & knowledge; welcome, Actions and Examples under Actions & client experience; diff and publish controls under Review & apply.
- Added separate status indicators for **content/CORS changes** and **AI/reliability settings**. They have separate save/publish paths and are not represented as one combined deployment.
- Added a welcome-message preview and clarified that Save welcome message changes local frontend-kit settings only. Re-export the frontend kit to apply it to a website.
- Preserved Operations, release history, backups, raw diagnostics, Production Qualification, Observability, Test Lab, credential dialog and Release V scheduler controls.

### Provider discovery and feedback

- Clarified that compatible model catalogs load automatically after a valid provider key is entered; manual retry remains available.
- Preserved stale-response rejection and per-provider catalog handling.
- Automatic catalog fetch failures now report inline without playing the generic error buzz during ordinary key typing. Manual retry continues to provide explicit feedback.
- Preserved the safe local token estimate when optional provider token measurement is unavailable.

### Responsive and accessibility improvements

- Added responsive configuration navigation, compact context summaries, section scroll offsets, clearer status announcements, better long-string wrapping and dedicated mobile layout rules.
- Retained all existing control IDs to preserve event handlers, Copilot form-prefill and regression selectors.

## Compatibility and safety

- No Worker runtime source, generated Worker schema, project config schema, frontend action protocol, Copilot action definition, manifest fingerprint, account assignment, provider policy, fallback eligibility, budget policy, CORS rule, storage default or production-approval policy was changed.
- The 14-action Copilot contract remains canonical and unchanged.
- Primary/fallback keys remain request-scoped; the key fields remain blank when editing saved projects. Empty keys preserve existing secrets.
- Local Generate remains local-only. Preview plan remains read-only. Deploy and Manage publish operations retain exact-target checks and explicit confirmations.
- The frontend welcome message remains separate from the built-in Studio Copilot greeting and does not change Worker runtime behavior.
- Release V's paced, sequential, retryable and resumable Live AI Qualification scheduler remains intact.

## Validation performed

| Check | Result |
|---|---|
| `node --check ui/app.js` | PASS |
| `node --test tests/studio/configuration-ux.test.mjs` | PASS, 8/8 |
| `npm test` | PASS, 588 passed, 0 failed, 1 skipped (589 total) |
| `npm run check` | PASS; includes the full local test suite, action-manifest sync, Copilot QA validate/contract/handler/simulate and English/Spanish Examples checks |
| Copilot contract tests | PASS, 18/18 |
| Copilot handler tests | PASS, 7/7 |
| Copilot simulation tests | PASS, 18/18 |
| English Examples validation | PASS, 90 examples / 18 use cases |
| Spanish Examples validation | PASS, 90 examples / 18 use cases |
| `npm run falco:qa:full` | BLOCKED for browser completion: all 10 Browser E2E cases were skipped because Playwright is not installed; command correctly refused to report full QA complete |
| `npm ci --ignore-scripts --no-audit --no-fund` | Timed out while resolving dependencies; no successful Playwright installation |
| Native Windows launcher/browser/manual acceptance | NOT RUN in this Linux build environment; existing launcher binary carried forward unchanged |
| Real provider calls / Cloudflare writes | NOT RUN; none authorized or required for this UI implementation |

A static render of the real HTML/CSS was inspected at desktop and mobile viewport sizes. Those images are explicitly labelled static previews; they are not browser E2E evidence and do not validate JavaScript behavior. The browser navigation policy in this environment also prevented a real local Studio session from being exercised.

## Required before client approval

1. Install the candidate in a fresh sibling directory on Windows and verify the footer/app version.
2. Run `npm ci`, install Playwright Chromium and rerun Browser E2E plus Technical Qualification.
3. Execute UIX-001 through UIX-009 from the manual retest guide, one case at a time.
4. Re-run the historical 82-case Factory/Integration register and the mandatory 40-case Copilot manual suite as applicable.
5. Continue the separate Live AI, authorized preview/deployed integration and revision-bound human approval gates from the engineering handoff.

Release W is a redesigned candidate, **not Production Ready and not approved for client use** until those gates are completed on the exact packaged candidate.
