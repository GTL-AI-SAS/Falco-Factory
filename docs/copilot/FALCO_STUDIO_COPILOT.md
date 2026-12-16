# Falco Studio Copilot v2 — active integration

## Target and preservation boundary

The active local Factory integration targets the recreated Worker **`falco-studio-copilot`**, using the 15-action public contract from the supplied `falco-studio-copilot-frontend-kit` package. The user confirmed that the previous deployment with this exact name was deleted and the new Worker was created through Studio under the same name. Therefore, `v2` identifies only this repository's integration/QA-package revision; it is not a separate Cloudflare Worker. The previous QA package is archived under `falco-qa/archive/` for historical comparison only.

Canonical endpoint (must pass live preflight before benchmark):

- Chat: `https://falco-studio-copilot.gtl-ai.workers.dev/chat`
- Health: `https://falco-studio-copilot.gtl-ai.workers.dev/health`
- Required action protocol: v3
- Factory source archive baseline inspected for UI Intelligence v1: v1.12.33; Worker runtime target: v1.12.0. The live deployment and `/health` response remain unverified until checked in Studio.

If Studio reports a different endpoint, update `copilot/config.js`, `copilot/ACTIONS_MANIFEST.json`, and the active QA package's `falco-spec.json` and `actions-manifest.json` consistently. The active package is `falco-qa/falco-studio-copilot-v2/`; `falco-qa/registry.json` maps the actual Worker name to that directory.

The local `WORKER_INSTRUCTIONS.md` and `WORKER_KNOWLEDGE.md` copies are synchronized with the supplied Spanish configuration. The Knowledge identity paragraph now names `falco-studio-copilot`; the `v2` suffix is only a configuration/QA revision label. Verify the remote export before publishing. The 15 canonical action descriptions and QA fingerprint are synchronized with the Factory action manifest.

## Request architecture

```text
Falco Studio UI
  └─ Embedded Falco widget
       ├─ Falco client + action controller (frontend-kit-template)
       ├─ canonical 15-action manifest (copilot/actions.manifest.js)
       └─ same-origin POST /api/copilot/chat
              ├─ requires X-Falco-Local-Token
              ├─ validates bounded chat/action-result contracts
              ├─ forwards only to the fixed `falco-studio-copilot` Worker URL
              └─ returns a sanitized response/action proposal
```

The browser does not call the public Worker directly. This avoids browser CORS preflight and keeps the local Studio port out of the Worker origin allowlist. The local token is sent only to the same-origin proxy. Wrangler credentials and provider keys remain in the local Studio process and are not attached to chat messages. Visible Copilot controls, confirmation text and workflow status messages are Spanish-first.

## integration action-contract delta

The active manifest is pinned from the supplied frontend-kit export. Its action IDs include the 14 existing Studio actions plus `studio.ui.navigate_to`, but two capabilities are more explicit:

- `studio.create.configure` accepts optional `business` and `model` values and returns scalar readiness metadata: `businessRequired`, `modelRequired`, `providerKeyRequired`, and `configuredFields`. The host only selects a requested model if it already exists in the loaded model dropdown; it never invents a model or handles provider keys in chat.
- `studio.workers.discover` and `studio.worker.load` allow `accountId`/`authProfile` to be omitted when Studio has a selected target. The host resolves the exact selected account/profile. If the target is absent or ambiguous, the handler fails closed. `studio.worker.inspect` still requires an explicit `accountId` parameter.

The local action bridge remains allowlisted. Model-supplied URLs, HTTP methods, shell commands, filesystem paths, credentials and arbitrary scripts are not accepted.

## UI Intelligence v1 — semantic navigation

`studio.ui.navigate_to` extends the existing `studio.navigate` workspace switch with safe in-app section navigation. It resolves `data-falco-anchor`, accessible titles, aliases and semantic headings; switches between Create, Manage and Connections through the native `switchMode`; scrolls the nearest nested panel or document; and briefly highlights the destination. Hidden destinations may return a visible fallback (for example, LIVE TEST OPERATIONS → Production Qualification when no live run is active). Ambiguous destinations fail closed and ask the user to choose. `expand: true` is only sent when the user explicitly asks to open a collapsed section.

The Worker proposes only the bounded `target`, optional `scope` and optional `expand` values. The local host performs all DOM resolution and scrolling. It never accepts a model-supplied selector, script, arbitrary click or URL. Navigation does not run tests, alter data, save forms or call Cloudflare.

## Action execution and safety

The Worker proposes actions; the embedded widget validates them against the pinned manifest. A local fixed handler in `ui/copilot-actions.js` invokes the existing authenticated Studio API routes. Confirmation is required for each action marked `requiresConfirmation`.

- Configure Create only prefills local form fields; it does not generate files or deploy.
- Load reuses a compatible local/legacy source or reconstructs a new local Factory project from verified deployed settings/content when no local source exists. The recovery path reads Cloudflare only, writes local files and saves the remote baseline; it never modifies or deploys the remote Worker. Secret values and arbitrary custom runtime edits are not recoverable.
- Deploy uses the exact selected Create account/profile and requires a separate confirmation.
- Update requires the exact loaded local project and unsaved Manage changes.
- Local deletion is revision-checked and never deletes the remote Worker.
- Test Lab uses its isolated Preview and may incur provider usage.
- Remote Worker deletion, credential rotation, arbitrary HTTP, shell and filesystem actions are not exposed.
- `error`, `cancelled` and `unknown` action results stop sequential workflows. Unknown write/import outcomes are never retried automatically.

## QA package

Active QA package revision: `falco-qa/falco-studio-copilot-v2/` (actual Worker: `falco-studio-copilot`)

- 15 actions, fingerprinted against the Factory canonical manifest.
- 19 canonical use cases (15 approved, 4 draft) with deterministic fixtures.
- The 95-example library remains separate from Actions/Knowledge/Instructions. A Spanish-first 95-example library is prepared at `copilot/examples.es.json` (library version 1.2.0); it is validated but not imported into the deployed Worker; this source change is a local Factory configuration update only.
- 56 discovery records and 30 capability gaps carried forward from the v1 discovery baseline. The v2 account/Create delta is recorded, but discovery and product approval remain pending.
- Contract tests.
- Handler tests for the v2 host bridge.
- Deterministic workflow simulations.
- Browser E2E using the real Studio UI and fixed local handlers with mocked chat/Cloudflare APIs.
- 18 existing real-model live reasoning evaluations using synthetic action results only. The new semantic-navigation use case remains draft until Windows browser acceptance; it is not included in production live qualification.

The pre-recreation QA package is archived under `falco-qa/archive/` and is not registered.

The local UI navigation implementation is covered by deterministic unit/handler/simulation tests and a Chromium DOM-level test. Full Studio widget E2E acceptance remains pending because Playwright is not installed; do not mark the new use case approved or run production live qualification until it passes on the Windows Studio build.

## Commands

Run the deterministic suites separately:

```bash
npm test
npm run falco:check-actions
npm run falco:check-examples
npm run falco:check-examples:es
npm run falco:qa:lifecycle
npm run falco:qa:validate:v2
npm run falco:qa:contract:v2
npm run falco:qa:handler:v2
npm run falco:qa:simulate:v2
npm run falco:qa:browser:v2
```

Run the root, contract, handler and simulation suites without browser dependencies:

```bash
npm run falco:qa:core:v2
```

The full non-live command adds browser E2E and fails if that suite is entirely skipped:

```bash
npm run falco:qa:full
```

Browser prerequisites:

```bash
npm ci
npx playwright install chromium
```

A skipped browser suite is not a pass.

## Live Gemini reasoning benchmark

The 18-case production suite sends real chat requests to the recreated `falco-studio-copilot` Worker and evaluates Gemini's action proposals, parameter extraction, confirmation boundaries, workflow sequencing, and final responses. The harness supplies synthetic action results. It does **not** execute the Studio host handlers or make Cloudflare mutations.

The Worker has already been created through Falco Studio under the name `falco-studio-copilot`. Do not create another Worker. Before running, verify its `/health` endpoint returns HTTP 200, `status: "ok"`, `service: "falco"`, and `actionProtocolVersion: 3`. The QA CLI performs this health/protocol preflight itself and sends no model request if it fails.

Then run from an interactive terminal:

```bash
npm run falco:qa:live:v2
```

The CLI requires typing the exact Worker name `falco-studio-copilot` and typing `PRODUCTION`. Production is limited to the 18-case `use-cases` suite and a hard maximum of 60 chat HTTP requests. The expected benchmark usage is 44 chat HTTP requests. There are no automatic retries. The report records exact chat HTTP requests; internal Gemini call counts and token consumption are unknown unless the Worker exposes those measurements.

Supplemental live tests for clarification, unsupported operations, failure interpretation and smoke testing are included, but must run only against a separately configured staging/isolated target. No such target is currently configured.

## Updating the action manifest

`copilot/actions.manifest.js` is the canonical source. `copilot/ACTIONS_MANIFEST.json`, `copilot/ACTIONS.json`, and the v2 QA-package snapshot are generated representations.

After a reviewed contract change:

1. Update the canonical manifest.
2. Update or add the trusted local handler.
3. Run `npm run falco:sync-actions`.
4. Run `node falco-qa/cli.mjs sync --worker falco-studio-copilot` only after reviewing generated cases; approved use cases are preserved.
5. Update fixtures and fingerprints, then run all deterministic QA layers.
6. Keep product/discovery approval separate from implementation and test pass status.


## Confirmation/deployment recovery (2026-12-03)

The previous `studio.project.run_current` deploy path used the independent Create form even when the named project already existed locally. The corrected path binds confirmation to the exact local folder, revision, saved Cloudflare account and Wrangler profile, then checks that the remote Worker name is unused before a first deploy. It refuses to overwrite an existing remote Worker; use Manage → Update for that.

The confirmation gate now distinguishes cancellation, expiration and context invalidation. The original `actionRequestId` is propagated to `/api/jobs`, retained in operation history and protected by a persistent idempotency index. Structured, allowlisted lifecycle events are persisted under `.falco-operations/copilot-lifecycle.json`; neither that telemetry nor the idempotency index stores provider keys.

A quota-free A/B plan for Examples arms 0 and 3 was prepared with Gemini `gemini-3.1-flash-lite`; it made no provider or Cloudflare calls. The December 4 handoff records partial manual observations: navigation, local inventory, connection verification and basic chat were observed, while remote inspection/load and multi-step continuation were blocked. Release J adds automated regression coverage but does not count those tests as manual acceptance. See:

- `docs/copilot/status/COPILOT_CONFIRMATION_ROOT_CAUSE_2026-12-03.md`
- `docs/copilot/status/COPILOT_EXAMPLES_EXPERIMENT_PLAN_2026-12-03.md`
- `docs/copilot/status/COPILOT_MANUAL_ACCEPTANCE_2026-12-04.md` (current status snapshot)
- `docs/copilot/status/COPILOT_MANUAL_ACCEPTANCE_2026-12-03.md` (historical untouched checklist)
- `copilot/EXAMPLES_README.md`
