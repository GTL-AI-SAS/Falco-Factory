# Falco Actions — Website and API Integration Guide

Falco actions let the model propose a specific capability declared in `ACTIONS_MANIFEST.json`. A proposal is not an execution result. The website validates the proposal and invokes only a handler explicitly registered by the website developer.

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
