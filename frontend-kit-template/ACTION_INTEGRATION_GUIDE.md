# Falco Actions — Website and API Integration Guide

Falco actions let the model propose a specific capability declared in `ACTIONS_MANIFEST.json`. A proposal is not an execution result. The website validates the proposal and invokes only a handler explicitly registered by the website developer.

## 0. Discover user goals before implementing actions

Before coding, execute `USE_CASE_DISCOVERY_AGENT.md` as a separate read-only phase. Prefer a dedicated Discovery subagent; if unavailable, the Integration Agent must perform the same isolated stage without changing code. Inspect product requirements, Instructions/Knowledge, existing UI flows, Actions manifest, action handlers, host API contracts and documented safety boundaries. Start from user outcomes, not action IDs. Combine capabilities into end-to-end conceptual workflows and identify missing actions, handlers, APIs, business rules and permissions.

Write the required discovery outputs to `falco-qa/<worker>/discovery/`: `discovery-catalog.json`, `capability-gaps.json` and `discovery-notes.md`. Classify each candidate as `supported`, `proposed` or `unsupported`, attach evidence and confidence, and keep `reviewStatus: draft` until a human explicitly approves it. A declared action is not proof that a user goal is supported end-to-end; verify the host handler and real API behavior.

Stop for human scope review before implementation. Once approved, map accepted discovery IDs to canonical `UC-*` cases and actual action/handler workflows. The QA Agent derives executable tests from those approved cases and implemented contracts, not from the Actions manifest alone. See `USE_CASE_DISCOVERY_AGENT.md` for the complete role and schema requirements.

## 1. Keep the manifest authoritative

The manifest is verified against the deployed Worker's `CLIENT_ACTIONS_JSON` binding during export. An empty `actions: []` means chat-only. Each action has a fixed ID, a bounded parameter schema, optional confirmation requirements and a public result-field allowlist.

The model cannot provide an endpoint URL, HTTP method, headers, credentials, JavaScript, CSS selectors or executable code. Do not add those fields to the manifest.

## 2. Register handlers in the host website

```js
import { createActionController } from './actions/action-controller.js';
import { falcoActions } from './actions/actions.manifest.js';
import { workspaceApiHandlers } from './integration/api-actions.example.js';

// This must be the host application's existing, trusted API client.
const apiHandlers = workspaceApiHandlers(appApi);
const controller = createActionController(falcoActions, apiHandlers);

// After receiving a validated Falco response:
if (result.action) {
  const outcome = await controller.dispatch(result.action, {
    requestId: result.actionRequestId,
    confirmed: userConfirmed,
    signal: abortController.signal
  });
  // Display outcome.result; never treat the proposal itself as proof of success.
}
```

`integration/api-actions.example.js` demonstrates fixed handlers for:

| Action | API pattern | Confirmation |
|---|---|---|
| `api.records.get` | GET a known record | No; read-only |
| `api.tickets.create` | POST a ticket | Required |
| `api.tickets.update` | PATCH a ticket | Required |
| `api.records.archive` | Archive a record using a DELETE-style operation | Required |

The example expects the host API client to expose `getRecord`, `createTicket`, `updateTicket` and `archiveRecord`. Adapt those four calls to the application's existing API layer. Keep authentication, CSRF checks, authorization and business validation in the host application or its backend. Never put provider API keys, Cloudflare secrets or privileged credentials in browser code.

## 3. Confirmation, idempotency and safe results

- Read-only GET handlers may run without confirmation.
- Every write should require confirmation and use the controller's `idempotencyKey` to prevent accidental duplicate submissions.
- Pass the provided `AbortSignal` to the API client where supported.
- Return only `{ ok:true, data:{...}, message:'...' }` with fields declared in `resultFields`.
- Do not return raw response bodies, headers, credentials, internal stack traces or private customer data.
- On failure, return a bounded public error code and safe message. Never claim success before the API confirms it.
- Archive is not permanent deletion in this example. Add any destructive operation only with explicit product authorization, confirmation and backend enforcement.

## 4. Mandatory checks before delivery

- [ ] The deployed manifest and local handler IDs match exactly.
- [ ] Invalid IDs, extra fields and invalid parameter values are rejected.
- [ ] The model cannot choose a URL, method, header, credential or arbitrary code.
- [ ] Every write requires a user confirmation and carries an idempotency key.
- [ ] The backend independently authenticates and authorizes every API request.
- [ ] Only explicitly allowed public result fields are returned to the model and chat.
- [ ] A failed, cancelled or uncertain operation is never described as successful.
- [ ] Asking an unrelated question does not execute an action.
- [ ] Missing handlers fail safely and do not silently claim completion.
- [ ] The website's real API validation remains authoritative.

## Architecture boundary

The Cloudflare Worker validates and proposes an action. The website controller validates it again and calls only the registered handler. The handler delegates to the host application's existing API client. Falco does not provide a general-purpose HTTP proxy and never lets model output select arbitrary network destinations.


## 5. Use cases and deterministic workflow QA

Every integration must preserve the exported `falco-qa/` package. Its action-derived use cases start as `draft`. Review the host application's real behavior and convert those capability drafts into user goals. A workflow may contain multiple sequential action steps and conditional branches. Each step must reference a real action ID and valid parameters; every write must retain its confirmation requirement.

Generate executable deterministic fixtures for the full action sequence. Tests must assert the exact sequence, intermediate results, confirmation gates, final state and safe stop behavior. Do not call a model in contract or simulation tests. Browser tests should mock `/chat` and the host API. Live model evaluations belong only in `tests/live/` and must use `falco-qa/lib/live-client.mjs` so the explicit CLI request budget is enforced.

Use `node falco-qa/cli.mjs validate --worker falco-name`, then `contract`, `simulate` and `browser` when intentionally running those suites. Do not add QA suites to the host application's default `npm test` script. Live tests must never run automatically.


## 6. Sequential workflows (action protocol v3)

The exported kit reads the Worker's public `/health` response and selects the advertised action protocol. Protocol v2 remains single-action for compatibility. Protocol v3 permits the model to propose one next action after a **successful** action result, so the client can complete a bounded multi-step user workflow.

The widget executes sequentially, one action at a time. Every proposed action is validated again against the exported manifest and every action requiring confirmation receives its own confirmation UI. The maximum is five action steps per user request. Error, cancellation and `unknown` results terminate the workflow; an uncertain operation is never retried automatically. A repeated identical action within the same workflow is rejected. The model cannot submit an executable action list or bypass the local action controller.

A v3 frontend kit must only be used with a Worker whose `/health` advertises `actionProtocolVersion: 3`. Factory's export detects this automatically and falls back to protocol v2 if the health probe is unavailable.
