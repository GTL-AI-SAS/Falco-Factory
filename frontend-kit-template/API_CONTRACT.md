# Falco backend contract — v0.7

`GET /health` returns `{ "status":"ok", "service":"falco", "business":"...", "runtimeVersion":"...", "actionProtocolVersion":3 }` for the current runtime (no provider request). Older runtimes may omit `actionProtocolVersion`.

`POST /chat` expects `Content-Type: application/json` and:

```json
{ "message": "Hola", "history": [{ "role": "user", "content": "Buenos días" }], "actionProtocol": 3 }
```

Returns HTTP 200:

```json
{ "reply": "¡Hola!" }
```

Backend limits (current Factory Worker template): total request ≤ 16 KiB; current message ≤ 2,000 UTF-16 characters; history ≤ 8 entries with roles `user` or `assistant`, content ≤ 1,000 characters per entry; reply ≤ 4,000 characters. The client enforces those limits and keeps only successful turns. Its history is in memory, not in localStorage.

Errors: non-200 responses include `{ "error": "error_code" }` where examples include `origin_not_allowed` (403), `rate_limited` (429), `invalid_chat_payload` (400), and provider availability errors (502/503/504). Be ready for browser network/CORS errors without an HTTP response. The client exposes `FalcoError.code`, `.status` and a user-safe `.message`.

No authentication token or provider key is sent from the browser. Public endpoints still require Cloudflare rate limiting and abuse protection. A browser `Origin` check is NOT an API authentication mechanism.

See `core/falco-client.js` for the executable contract.


## Client Actions v1.1 (optional, backwards-compatible)

With actions enabled, a successful response MAY include a declared proposal, for example `{"reply":"I can create that ticket after confirmation.","action":{"id":"api.tickets.create","params":{"title":"API access issue","priority":"high"}}}`. For interactive proposals, the Worker validates the action against its manifest and attaches a server-generated `actionRequestId` plus the exact registered `actionDefinition`. The browser MUST validate all three again and call only a registered handler. The handler may call a fixed method on the host application’s trusted API client; it must never accept arbitrary URLs, methods, headers or credentials from the model. Writes require confirmation and idempotency. `reply` never proves execution; `action` is only a proposal.

After execution, the client reports `{ "actionResult": { "requestId":"...", "action":{...}, "status":"success|error|cancelled|unknown", "data":{...}, "message":"..." } }` with the next chat request. Result fields are restricted to the action's `resultFields`. Legacy clients can ignore interactive action metadata. Protocol 2 supports one action proposal per user turn. Protocol 3 permits one next action proposal only after a successful validated client-reported result; each proposal still passes the same manifest validation and local confirmation. `error`, `cancelled` and `unknown` results terminate continuation. The frontend enforces a maximum of five sequential actions, requires enough bounded history to retain the original goal and compact prior action results, and rejects repeated identical actions in the same workflow. The protocol is selected from the Worker's public `/health` capability; use protocol 2 when that capability is not advertised.


Release A (runtime 1.11.1): protocol 3 continuation messages are control messages, not new user goals. The original intent is retained in bounded history, followed by earlier compact, client-reported action results and the most recent assistant proposal. The latest full correlated result is supplied in `actionResult`. A completed request ID or identical action and parameters cannot execute again within that workflow. Host confirmation is separate from model output and bound to the proposal and local target context. These guards are session/workflow-local, not distributed idempotency guarantees.

## Falco v1.2 — Diagnóstico seguro de errores

`/chat` puede devolver `{ "error": "provider_model_not_found", "message": "...", "providerStatus": 404, "requestId": "UUID", "retryable": false }` con estado HTTP no 2xx. **Nunca renderices cuerpos de error crudos del proveedor ni claves de API.** El frontend puede mostrar el `requestId` y `providerStatus` para soporte técnico; usa `textContent` y evita insertar HTML no confiable. El código de error permite distinguir modelo inexistente, clave rechazada, límite gratuito, timeout, JSON inválido y bloqueo de seguridad. Cuando `retryable` es false no repitas automáticamente la petición; no malgastes cuota de Gemini. Las acciones solamente pueden ejecutarse cuando `/chat` devuelve una respuesta exitosa, válida y verificada por `action-controller.js`.
