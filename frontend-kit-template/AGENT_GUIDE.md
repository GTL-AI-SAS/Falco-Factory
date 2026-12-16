# Handoff to the design/integration agent

> **MANDATORY DELIVERY CONTRACT (READ FIRST): `LEER_PRIMERO_AGENTE.md`.**
>
> When handing off an integrated client website, you **MUST provide `ABRIR_DEMO.cmd` at the root of that final website**, not just in the Falco kit. It must launch the complete website over HTTP on `http://localhost:3000/` and open the browser with a double-click on Windows. Never use `file://` to test the integrated widget. For static websites, copy `integration/ABRIR_DEMO.cmd` and `integration/tools/falco-static-server.mjs` from this kit to the site's root and `tools/` folder. For Vite/Next/React, adapt the CMD to launch the real framework dev server on port 3000. See the required checklist in `LEER_PRIMERO_AGENTE.md`.

You are receiving Falco's **neutral transport + example presentation**, not a visual design specification. **Your job is to create the best chat interface for the host website.** You may make it editorial, minimal, animated, full-screen, inline, or floating. Do not preserve the demo look unless it serves the site's art direction.

## Client Actions v1.1 — IMPORTANT

**READ `ACTION_INTEGRATION_GUIDE.md` and `ACTIONS_MANIFEST.json` BEFORE CODING.** An action is a proposal, never permission to execute arbitrary code. The client validates each proposal against the manifest and dispatches only through a fixed handler registered by the host application. API handlers must call the host application’s trusted API client; never let model output select URLs, methods, headers or credentials. Writes require confirmation, idempotency and backend authorization. A successful chat reply does not guarantee an action occurred.

## Ownership boundaries

**YOUR TERRITORY — edit freely:**
- `widget/falco-widget.html` — markup, content hierarchy, data hooks (update selectors together).
- `widget/falco-widget.css` — typography, colors, layout, responsive, motion.
- `widget/falco-widget.js` — event handling, UI state and rendering. Feel free to replace it outright.
- `config/falco.config.js` — public labels, welcome text, *public* Worker endpoint if required.
- Any page-specific React/Vue/Next/HTML integration files you create.

**STABLE TRANSPORT — prefer not to edit:**
- `core/falco-client.js` — sends POST /chat, bounds message/history, handles timeouts and errors.
- Contract and security rules in `API_CONTRACT.md`.

For a bespoke UI, simply import:

```js
import { createFalcoClient } from './core/falco-client.js';
import { falcoConfig } from './config/falco.config.js';
const falco = createFalcoClient({ endpoint: falcoConfig.endpoint });
const { reply } = await falco.send('Hola, ¿qué ofrecen?');
// Render reply safely with textContent, never innerHTML.
```

## Integration checklist

1. **Deliver `ABRIR_DEMO.cmd` at the final website root and test it; this is non-optional.** Read `LEER_PRIMERO_AGENTE.md` before integrating.
2. Keep the original **Worker URL**. Do not call Gemini or OpenAI from the browser.
3. Never place secrets in frontend files, analytics, logs or GitHub.
4. Keep messages as plain text or sanitize any markdown renderer. Never use unsafe `innerHTML` on model output.
5. Preserve keyboard operation, meaningful labels, focus handling and reduced-motion support.
6. Respect mobile viewports, error/loading states, disable duplicate submissions.
7. Read `ALLOWED_ORIGINS.md` before deploying: only the exact listed website origins may call `/chat` from browsers. If the target origin is missing, update Allowed Origins in Factory first, then re-export. Never authorize `Origin: null` or use `*` as a workaround.
8. Test: `/health`, `/chat`, mobile, keyboard, CORS preflight in the browser, timeout, HTTP 429 and malformed messages. A successful curl test does not prove browser CORS works.
9. Keep backend prompt/FAQ edits in **Falco Factory Studio**, not the widget.
10. Include final README instructions for end users: `ABRIR_DEMO.cmd` → `http://localhost:3000/` → keep terminal open. For HTTPS GitHub/Cloudflare Pages, authorize the real published origin separately.

## Framework freedom

You may wrap the client in React, Next.js, Vue or Svelte — the kit itself deliberately uses zero frameworks and needs no bundler. A framework-specific adapter is not necessary to access the API. The **website launcher** must however start the correct development server for that framework.

## Constraints that should never silently change

- Request includes `{ "message": "...", "history": [...], "actionProtocol": 2|3 }`; protocol 3 also sends a validated `actionResult` when continuing a workflow.
- An interactive action proposal includes `action`, a server-owned `actionRequestId`, and its registered `actionDefinition`. The frontend validates all three before showing confirmation or dispatching a fixed handler.
- Protocol 2 remains single-action. Protocol 3 permits one next action after a successful result, with a five-step maximum, separate confirmations, duplicate-action rejection and fail-closed handling of error/cancelled/unknown results.
- Maximum user message: 2,000 characters; previous history: 8 entries, 1,000 characters each; maximum request body: 16 KiB.
- AI errors are structured as `{ "error": "code" }` with non-2xx status.


## Falco v1.2 — Diagnóstico seguro de errores

`/chat` puede devolver `{ "error": "provider_model_not_found", "message": "...", "providerStatus": 404, "requestId": "UUID", "retryable": false }` con estado HTTP no 2xx. **Nunca renderices cuerpos de error crudos del proveedor ni claves de API.** El frontend puede mostrar el `requestId` y `providerStatus` para soporte técnico; usa `textContent` y evita insertar HTML no confiable. El código de error permite distinguir modelo inexistente, clave rechazada, límite gratuito, timeout, JSON inválido y bloqueo de seguridad. Cuando `retryable` es false no repitas automáticamente la petición; no malgastes cuota de Gemini. Las acciones solamente pueden ejecutarse cuando `/chat` devuelve una respuesta exitosa, válida y verificada por `action-controller.js`.


## Mandatory discovery-first integration process — DO THIS BEFORE CODING

**Read and execute `USE_CASE_DISCOVERY_AGENT.md` before implementing actions, handlers, UI or tests.** This is a distinct, read-only discovery stage. If subagents are available, delegate the file to a dedicated Use-Case Discovery Agent. If not, perform the same role as a separate phase without editing code.

The Discovery Agent must work backwards from user goals and inspect Instructions, Knowledge, product/user requirements, the Actions manifest, handler implementations, host APIs and existing workflows. Do not mechanically rename each action into a use case. Discover end-to-end user outcomes, combine capabilities into conceptual multi-step workflows, identify ambiguity/recovery/safety paths, and record missing capabilities.

It must produce `falco-qa/<worker>/discovery/discovery-catalog.json`, `capability-gaps.json`, `discovery-notes.md` and the sibling `product-spec.json`. Every discovery record must be typed as a user journey, supporting capability, cross-cutting requirement or negative scenario. Map all records to recommended scope dispositions (`copilot_core`, `ui_assisted`, `defer`, `out_of_scope`) and priorities (P0–P3), identify umbrella/duplicate relationships, and produce a prioritized implementation roadmap. These are recommendations only; keep product approval pending. Every candidate must be classified as `supported`, `proposed` or `unsupported`, with evidence, confidence and a separate review status. New candidates start as `draft`; the Discovery Agent cannot approve its own findings.

**Human review gate:** pause after discovery and present the catalog and capability gaps for approval before implementation begins. Implement only explicitly approved scope. If an autonomous task has explicit authority to proceed without a review round-trip, limit implementation to evidence-backed `supported` goals and leave all `proposed`/uncertain items as drafts. Never silently expand scope.

The Integration Agent then maps approved discovery IDs to canonical `UC-*` entries, maps conceptual steps to real action IDs/handlers, and reports unresolved gaps. The QA stage generates executable tests from approved discovery plus the implemented contracts. These are separate responsibilities even if one agent performs multiple stages.

## Mandatory per-Falco QA package

The exported kit now includes `falco-qa/`. **Do not omit it from the host application's repository.** It contains a persistent QA specification generated from the exact exported action manifest.

The initial `use-cases.json` contains action-derived `draft` capability candidates, not approved product requirements. First complete the mandatory discovery package in `discovery/` using `USE_CASE_DISCOVERY_AGENT.md`. Then map human-approved discovery goals into canonical user goals; combine actions into ordered multi-step workflows where appropriate; document branches, preconditions, intermediate states, final assertions and recovery behavior. The Actions manifest alone is never sufficient product evidence. Product-scope recommendations must distinguish Copilot-owned work from UI-assisted, deferred and out-of-scope behavior. Mark a use case `approved` only after the workflow and deterministic tests are complete. Every approved step needs a specific observable `expectedResult`, and its simulation fixture must include one explicit `expectedResults` assertion per step. Preserve existing approved cases when regenerating the package.

The integration delivery MUST include:

- `falco-qa/<worker>/falco-spec.json`
- `falco-qa/<worker>/use-cases.json`
- `falco-qa/<worker>/action-coverage.json`
- Deterministic fixtures and executable contract/simulation tests.
- Host-specific Playwright tests in `tests/browser/` for the real integration UI.
- Optional live evaluations in `tests/live/`, gated as described in the QA README.

Use the QA CLI explicitly:

```bash
node falco-qa/cli.mjs list
node falco-qa/cli.mjs validate --worker __WORKER_NAME__
node falco-qa/cli.mjs contract --worker __WORKER_NAME__
node falco-qa/cli.mjs simulate --worker __WORKER_NAME__
node falco-qa/cli.mjs browser --worker __WORKER_NAME__
```

Contract and simulation tests use no model calls. Browser tests must mock `/chat` and host APIs by default. Live tests are NEVER part of ordinary `npm test`, builds, deployment or chat. They require a configured staging/isolated endpoint, the dedicated `live` command, a request budget, `--confirm-live` and typing the exact Worker name in an interactive terminal.

Protocol v3 integrations must keep `maxHistory >= maxWorkflowSteps + 2` (default: 8 history entries for at most 5 actions) so the original user goal and compact action-result context survive every continuation. Do not increase the Worker history limit without reviewing the 16 KiB request budget.


## Factory qualification delivery (mandatory)

Create and deliver a reviewed `TESTS.json` for this Falco using [QUALIFICATION_TESTS_GUIDE.md](QUALIFICATION_TESTS_GUIDE.md), `QUALIFICATION_TESTS.schema.json` and `TESTS.example.json`. This is separate from the portable QA suite. Derive tests from approved use cases and the exact action manifest; include positive, cancellation, negative and manual evidence cases. Do not ship the example as approved evidence or invent capabilities.
