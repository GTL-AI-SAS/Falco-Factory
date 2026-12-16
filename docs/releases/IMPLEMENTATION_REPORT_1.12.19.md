# Implementation report — Falco Factory v1.12.19 / Release W

**Prepared:** 6 December 2026  
**Baseline archive:** `GTL_AI_Falco_Factory_v1.12.18(1).zip`  
**Candidate:** v1.12.19 / Release W  
**Disposition:** implementation and local source regression PASS; native Windows/browser/manual acceptance pending; not Production Ready.

## 1. Baseline verification

- Inspected the supplied v1.12.18 archive and confirmed its package version and Release V identity.
- ZIP integrity was checked during extraction; the archive contained 580 entries and 3,907,951 bytes, consistent with the supplied implementation report.
- Read `AGENTS.md`, `README.md`, release history, package metadata, runtime manifest, QA registry, UI source, host/project APIs, action contract, frontend-kit integration and the supplied engineering handoff, implementation prompt, prior implementation report and 82-case historical QA definitions.
- Reconciled the handoff's reported Release V status with the actual supplied ZIP; historical evidence was retained and not promoted to Release W.
- Audited the Create form's `config()` payload, Generate/Deploy job paths, Manage `manageEdits()` and settings job paths, frontend-settings endpoint, model catalog lifecycle, project loading/persistence, dirty/diff state, qualification/observability panels and Copilot integration selectors.

## 2. Audit findings and design decisions

### Before

- Create exposed the deployment account in the final launch section, far from the Worker identity/origin fields.
- The welcome message lived with Worker identity even though it belongs to the exported frontend widget.
- The content capacity/token meter was nested in the Actions editor, while it measures shared behavior/knowledge and action context.
- Observability configuration was hidden in Create's general Advanced section.
- Manage placed origins, storage, welcome, knowledge editors, actions, Examples, diff/publish and provider/cost settings in one long, flat editor/Operations structure.
- The user had to infer which changes were local, which were Worker content/CORS changes, which changed provider settings/secrets, and which only affected the frontend kit.
- The existing provider catalog scheduler already supported automatic fetch and stale-response serials, but the copy and feedback did not make that lifecycle clear. Automatic fetch errors could play the generic error sound while a user was still entering a key.

### After

- Create and Manage share a five-area mental model and section vocabulary.
- Create remains a jumpable guided form, not a blocking multi-page wizard. A compact context strip keeps Worker, model, Cloudflare target and local build readiness visible.
- Exact account selection now sits with identity and origins. Review distinguishes read-only Preview, local-only Generate and confirmed remote Deploy.
- Instructions, FAQ, storage, Knowledge sections and capacity/token meters are grouped under Behavior & knowledge.
- Actions, Examples and the frontend welcome message are grouped under Actions & client experience. The welcome message has a preview and remains separate from the built-in Copilot greeting.
- Create observability and Manage provider/fallback/budget/telemetry controls are grouped under AI & reliability.
- Manage has separate live status indicators for content/CORS changes and AI/reliability settings. The welcome message retains its own local-save status.
- Operations, release history, backups, raw diagnostics, Production Qualification, Observability, Test Lab and scheduler controls remain accessible.
- Responsive rules support desktop, narrow desktop and mobile layouts; sticky navigation uses section scroll offsets to avoid covering target headings.

### Important behavior distinctions preserved

- Generate writes local files only. Preview is read-only. Deploy is a separate confirmed remote write.
- Manage Save & Deploy Changes applies content/CORS; Save settings & deploy applies provider/fallback/budget/telemetry; Save welcome message saves local frontend settings only.
- Create exposes one optional fallback tier; Manage additionally exposes its existing ordered three-tier chain. The redesign did not invent or remove configuration capability.
- Provider keys remain request-scoped. Empty credential inputs on a loaded project preserve existing secrets.
- The frontend welcome message does not alter the Worker runtime or built-in Studio Copilot greeting.

## 3. Field inventory and coverage

- Added `docs/qa/CREATE_EDIT_FIELD_INVENTORY_v1.12.19.md` mapping existing Create and Manage controls to config/API paths, defaults, required/optional state, dependencies, validation, secret handling, side effects, new location and regression IDs.
- Preserved all existing control IDs to protect Copilot form-prefill and regression selectors.
- Added `docs/qa/CREATE_EDIT_UI_TRACKER_v1.12.19.md` with all 82 historical STU/COP/INT cases, immutable 5 December historical statuses, current Release W `NOT RUN` state and nine new UIX cases.
- Added `docs/qa/CREATE_EDIT_UI_MANUAL_RETEST_v1.12.19.md` with one-case-at-a-time operator instructions, prerequisites, side effects, expected results and stop conditions.
- The tracker preserves the full historical FMT-001–FMT-030 register, later FMT-031/FMT-032 overlay, QA-DEV-001 deviation and SEC-001 owner action. FMT-008 remains historically closed; FMT-023 remains proposed and unauthorized. No finding was closed from source inspection alone.

## 4. Files changed

**Application/UI**

- `ui/index.html` — regrouped Create/Manage controls, navigation, review labels, context strip, welcome previews and status chips.
- `ui/styles.css` — responsive guided-navigation, context, section, preview and status styling.
- `ui/app.js` — Create readiness/context summary; separate Manage AI-settings dirty state; live welcome preview; navigation to collapsed Manage sections; automatic catalog feedback that suppresses generic error sound for automatic fetches while preserving manual retry and stale-response rejection.

**Version metadata**

- `package.json`, `package-lock.json`, `lib/shared/args.mjs` — Factory version 1.12.19.
- `tests/projects/project-refresh.test.mjs`, `tests/studio/cli.test.mjs` — expected Factory version updated.

**Regression and documentation**

- Added `tests/studio/configuration-ux.test.mjs` (8 tests).
- Updated `AGENTS.md`, `README.md`, `docs/README.md`, `docs/REPOSITORY_STRUCTURE.md`, `docs/releases/FACTORY_HISTORY.md`.
- Added Release W notes, upgrade/rollback guide, field inventory, retest tracker, manual retest guide and static layout previews.

No Worker runtime, generated schema, Copilot action definition, action manifest, frontend action handler, production guard, qualification policy or Cloudflare resource was modified.

## 5. Validation results

| Command / check | Result |
|---|---|
| `node --check ui/app.js` | PASS |
| `node --test tests/studio/configuration-ux.test.mjs` | PASS, 8/8 |
| `npm test` | PASS, 588 passed, 0 failed, 1 skipped (589 total) |
| `npm run check` | PASS |
| Copilot contract suite invoked by `npm run check` | PASS, 18/18 |
| Copilot handler suite invoked by `npm run check` | PASS, 7/7 |
| Copilot simulation suite invoked by `npm run check` | PASS, 18/18 |
| English Examples validation | PASS, 90 examples / 18 use cases |
| Spanish Examples validation | PASS, 90 examples / 18 use cases |
| `npm run falco:qa:full` | EXIT 1 by design: 10/10 Browser E2E cases skipped because Playwright is not installed; CLI refused to claim full QA success |
| `node tests/e2e/release.mjs` | BLOCKED: the release browser test imports Playwright, which is not installed in this host |
| Release ZIP validation | PASS: 592 entries; ZIP integrity clean; package and lock version 1.12.19; canonical action manifests byte-identical to Release V; no private local project/credential/operation state included |
| `npm ci --ignore-scripts --no-audit --no-fund` | Timed out while resolving dependencies; Playwright could not be installed |
| Real browser Studio session / native Windows launcher tests | NOT RUN; Chromium localhost navigation was blocked in this build environment and the host is Linux |
| Real provider calls / Cloudflare writes / deployments | NOT RUN; no authorization was given or needed for this UI task |

### Visual evidence boundary

The four PNGs under `docs/qa/screenshots/release-w/` are static renders of the actual Release W HTML/CSS at 1440×1000 and 390×844. Application scripts and network requests were intentionally disabled. They demonstrate layout only; they are not screenshots of a running Studio session and do not prove JavaScript behavior, browser E2E, keyboard interaction, backend integration or native Windows layout. The README in that directory states this limitation.

## 6. Contract and runtime preservation

- Factory package version changed to 1.12.19; Worker runtime target remains unchanged.
- The canonical Copilot action manifest and 14-action protocol were not edited.
- The Release V Live AI scheduler/checkpoint implementation was not edited.
- Existing provider policy, fallback eligibility, rate limits, budgets, CORS, storage modes, account assignments, confirmation requirements and production approval guards were not edited.
- No real AI provider request or Cloudflare mutation was made.

## 7. Remaining work and release disposition

1. Install the candidate in a fresh sibling directory on native Windows and confirm the Studio footer/about version.
2. Install pinned dependencies and Playwright Chromium; rerun the 10 Browser E2E tests and complete Technical Qualification on the exact candidate.
3. Run UIX-001–UIX-009 manually on Windows, then the impacted historical cases and the complete 82-case register as required.
4. Continue the 32-case Live AI campaign with the Release V paced scheduler only after separate authorization of provider, model, interval and request cap.
5. Complete remote/preview integration, 40 mandatory Copilot manual cases and revision-bound human approval from the supplied engineering handoff.

**Disposition:** Release W implements the requested Create/Edit redesign and passes the available local source/core regression. It is an acceptance candidate only. It is not Production Ready and must not be described as approved for client use until the remaining native/browser/manual/live/approval gates pass on the exact ZIP.

## 8. Package identity

The final ZIP SHA-256 is supplied in the separate `GTL_AI_Falco_Factory_v1.12.19.zip.sha256` file alongside the archive. It is not embedded in the ZIP because that would make the checksum self-referential.
