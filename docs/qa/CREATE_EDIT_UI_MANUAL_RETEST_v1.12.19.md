# Release W — Create/Edit manual retest guide

**Candidate:** Falco Factory v1.12.19 / Release W  
**Purpose:** verify the redesigned Create/Edit workflows on the native Windows build before the remaining Factory and Copilot acceptance campaign.  
**Important:** these are test definitions, not execution results. No test is PASS until the operator observes the expected result on the exact candidate ZIP.

## Safe test order

Run one case at a time in this order. Start with local/read-only behavior. Do not use a production Worker, production account, real customer content or live provider quota unless separately authorized. For Create, use a unique disposable Worker name. For Manage, use an isolated disposable linked project and its exact connection/account. Do not recreate `falco-studio-copilot` or modify Movens.

### UIX-001 — Minimal guided Create (P0)

**Prerequisites:** fresh Release W extraction; local Studio ready; no Cloudflare write authorization needed. A valid provider model catalog/key may be used only if available and authorized; do not paste a key into chat.  
**Side effects:** local project generation only. No Cloudflare writes.

1. Open Create new.
2. Confirm the five areas are visible and named: Identity & target; AI & reliability; Agent behavior & knowledge; Actions & client experience; Review & next step.
3. Enter a business label and a unique Worker suffix. Confirm the `falco-` prefix is fixed.
4. Keep the allowed origin at the local development origin or enter another exact test origin.
5. Choose the exact Cloudflare target only if needed for later deploy; local Generate must not require it.
6. Select a primary provider and model using the model catalog. Keep fallback disabled.
7. Leave Actions as `[]`, leave Examples retrieval disabled, and leave optional content at its safe defaults.
8. Review the context strip and readiness state. Open Review & next step.
9. Choose **Generate files** (LOCAL ONLY), not Deploy.
10. Confirm the generated project appears in the local project list and Manage selects that exact project/folder.
11. Compare Cloudflare inventory before/after if the test account is already authorized read-only; there must be no remote mutation.

**Expected:** guided sections are easy to scan; status updates are accurate; local generation succeeds; exact generated project is selected in Manage; no Worker, secret, KV namespace or deployment is created.  
**Stop if:** the UI requires an implicit account, selects a same-name project from another account, attempts a remote write, or reports success without a completed local job.

### UIX-002 — Advanced Create (P1)

**Prerequisites:** disposable project name; test-only provider key and exact target if provider checks or deployment are separately authorized.  
**Side effects:** local edits/imports by default; provider catalog/token-count calls only when explicitly used; no deployment in this case.

1. Open AI & reliability. Select a provider, enter a valid test key locally, and wait for automatic model discovery. Verify the selected model belongs to that provider.
2. Expand fallback. Enable it, choose a different provider, enter its separate key and verify its catalog loads automatically. Leave rate-limit fallback unchecked unless the test plan specifically authorizes it.
3. In Agent behavior & knowledge, load a starter template, import TXT/MD into Instructions and FAQ, and verify byte counts and content preservation.
4. Switch between Embedded and KV only to inspect preflight. Do not provision KV without separate authorization.
5. Inspect shared content, action binding and context/token meters. Confirm estimates are labelled approximate and optional provider measurement failure does not block editing.
6. In Actions & client experience, load the API Actions example, inspect validation and simulate only registered safe handlers. Do not execute a real website action.
7. Import a valid Examples library, edit/remove one example, export it and verify round-trip. Keep retrieval disabled unless specifically testing retrieval settings.
8. Edit the welcome message and confirm the preview changes.
9. Review advanced settings without enabling replacement or clearing content.
10. Use Preview plan only if desired; do not deploy.

**Expected:** each field remains reachable in the intended section; imports round-trip; capacity labels remain precise; fallback settings remain opt-in; secrets are never persisted to project/browser/logs; no remote write occurs.  
**Stop if:** a key appears in an exported file, project metadata, browser storage or log; a stale model catalog overwrites the newly selected provider; or any action executes without its normal explicit confirmation.

### UIX-003 — Manage edit round-trip and dirty states (P0)

**Prerequisites:** disposable local project linked to a test Worker, exact connection profile and account known; no remote publish authorization needed for the initial steps. Preserve a backup of the local project.  
**Side effects:** local editor changes only until explicit publish; optional local welcome-message save.

1. Open Manage Workers and select the exact project. Confirm the Worker/account context.
2. Open Identity & target. Change one harmless allowed origin in the editor buffer only.
3. Open Behavior & knowledge. Change one harmless instruction sentence and inspect the change chips.
4. Open Actions & client. Change the welcome greeting; verify the preview and the separate local-only status. Do not save it yet.
5. Open AI & reliability. Confirm saved provider/model are displayed. Confirm credential inputs are blank. Change a non-secret setting or select a different model only if the corresponding precheck is authorized.
6. Confirm **Content** and **AI settings** show separate dirty states. A blank credential field must mean “preserve existing secret,” not “clear secret.”
7. Use Discard edits for content changes and verify the original values return. Reopen the project and confirm persistence.
8. If testing local welcome save, use Save welcome message and confirm the dialog says local frontend settings only; verify no Worker job is started.
9. Do not press Save & Deploy Changes or Save settings & deploy unless separately authorized for this disposable Worker.

**Expected:** unchanged values round-trip; only intended fields become dirty; AI settings and content/CORS changes are distinct; secrets remain hidden; welcome save is local-only.  
**Stop if:** the selected account changes, a key is displayed, an unrelated setting changes, or an unknown remote outcome appears.

### UIX-004 — Navigation and responsive layout (P1)

**Prerequisites:** fresh local Studio; no credentials required.  
**Side effects:** local UI only.

1. At desktop width, navigate Create → Manage → Connections → Create.
2. In Create, use each of the five section links. Confirm the correct section is reached and the current step is indicated.
3. In Manage with a selected disposable project, use Target, AI, Behavior, Actions, Review, Operations and Quality links. Confirm collapsed parent panels open before navigation.
4. Use browser refresh/back where supported. Confirm selected project and current context do not unexpectedly change.
5. Repeat at a narrower desktop width and supported mobile width.
6. Use keyboard only: Tab, Shift+Tab, Enter/Space on links and buttons. Verify visible focus and that all controls can be reached.
7. Inspect long Worker names, long helper text, wide JSON and large textareas.

**Expected:** no clipping, horizontal overflow, overlap or hidden action buttons; section navigation does not trigger generation/deployment; focus remains visible; selected context is stable.  
**Stop if:** navigation loses unsaved edits without warning or moves to an unintended project/account.

### UIX-005 — Automatic provider catalog lifecycle (P1)

**Prerequisites:** dedicated test provider keys and explicit permission for catalog requests; no Worker deployment.  
**Side effects:** provider model-catalog reads; may consume provider quota.

1. In Create, select Anthropic, enter a valid test key and wait for the automatic model request.
2. Verify a loading state, one request, compatible models and a selected model.
3. Switch provider quickly while a request is pending (or use a controlled delayed fixture). Verify the old response cannot overwrite the new provider’s catalog.
4. Trigger a catalog failure in a fixture or with a known invalid test key. Verify an inline explanation appears and ordinary key typing does not play the generic error buzz.
5. Use the manual retry button and verify the request can be retried.
6. Repeat for fallback provider in Create.
7. Repeat in Manage for primary and fallback tiers. Verify saved model is retained on load and the key field is blank.

**Expected:** automatic discovery occurs after valid key readiness; no pointless request occurs without a key; stale results are discarded; explicit retry remains available; failures do not block unrelated edits.  
**Stop if:** a key is written to persistent storage/logs or the selected provider/model changes unexpectedly.

### UIX-006 — Welcome message and frontend kit (P1)

**Prerequisites:** disposable local project; no Cloudflare write authorization required.  
**Side effects:** local project/frontend-kit files only.

1. In Create, edit the welcome message and verify the widget preview.
2. Generate files locally. Inspect the exported frontend kit and confirm the greeting is present.
3. In Manage, change the greeting and verify the preview.
4. Use Save welcome message. Confirm the UI explains that it saves local frontend settings only and that the Worker is not deployed.
5. Re-export the frontend kit and confirm the new greeting appears.
6. Verify the built-in Falco Studio Copilot greeting has not changed.

**Expected:** Create/Manage values and preview are consistent; local save does not start a Worker deployment; the next frontend-kit export contains the saved greeting.  
**Stop if:** the welcome save triggers a Worker update or the built-in Copilot greeting changes.

### UIX-007 — Side-effect boundaries (P0)

**Prerequisites:** local fixture; read-only Cloudflare account is optional. Do not authorize any remote write for the first half.  
**Side effects:** first three steps are read-only/local; later operations require separate authorization.

1. Run Preview plan and verify it is explicitly read-only.
2. Run Generate files and verify only local files are written.
3. Inspect the Deploy to Cloudflare control. Verify it is visibly labelled remote write and requires exact target plus confirmation; do not click it without authorization.
4. In Manage, distinguish Save & Deploy Changes (content/CORS) from Save settings & deploy (provider/fallback/budget/telemetry) and Save welcome message (local frontend settings).
5. Inspect the diff and dirty indicators. Confirm provider settings are not silently included in content diff and welcome settings are not represented as Worker settings.
6. If separately authorized, repeat on an isolated disposable Worker and verify exact account/name, confirmation, job result and actual remote state.

**Expected:** each action advertises the correct scope; no hidden deployment or automatic promotion; unknown outcomes are inspected before retry.  
**Stop if:** any button’s actual effect differs from its label or target context is ambiguous.

### UIX-008 — Visual and accessibility pass (P2)

**Prerequisites:** no credentials required; use a populated fixture with long content.  
**Side effects:** screenshots only.

1. Capture Create and Manage at the normal desktop viewport, narrow desktop and supported mobile width.
2. Inspect all five sections and Manage operations/quality panels.
3. Verify headings, labels, required/optional indicators, help text, badges, long strings and editors.
4. Verify sticky navigation does not cover focused controls or anchor targets.
5. Verify status messages are announced, focus is visible and contrast is adequate in the supported dark theme.

**Expected:** no overlap/clipping, accidental horizontal scrolling, inaccessible controls or hidden qualification actions.  
**Stop if:** any control is unreachable or a status is communicated only by color/sound.

### UIX-009 — Qualification and operational compatibility (P0)

**Prerequisites:** candidate identity and local qualification fixture; no real provider or Cloudflare writes needed for deterministic inspection.  
**Side effects:** local diagnostic/qualification actions only unless a separate gate authorizes more.

1. Open Operations and Quality & Observability from Manage navigation.
2. Verify release history, backup, raw diagnostics, local bundle validation and runtime controls remain reachable.
3. Verify Production Qualification shows its current gate, prerequisites, candidate identity and explicit Production Ready state.
4. Verify Technical, Full local regression and Live AI controls remain accessible, including masked credentials, interval/cap, progress, Pause, Resume and Cancel.
5. Verify Observability profile, sampling, content-capture expiry/consent, Explorer and export controls remain accessible.
6. Verify Test Lab preflight, Preview lifecycle, API Inspector, cleanup recovery and Emergency Mode remain reachable.
7. Do not start a real Live AI run or Preview/deploy action without separate authorization.

**Expected:** all prior qualification and operational controls remain present and guarded; no readiness policy is relaxed; no gate is automatically promoted.  
**Stop if:** Production Ready is inferred from a green local test, approval is not revision-bound, or any live/remote operation begins without authorization.

## Final acceptance

The redesign is only one part of the larger campaign. After UIX retest, continue with the full historical 82-case register, the mandatory 40-case Copilot manual suite, the 32-case Live AI suite, Technical Qualification, full local regression, remote/preview integration, and human approval as described in the supplied engineering handoff. Do not mark the product client-ready based on the Create/Edit UX tests alone.
