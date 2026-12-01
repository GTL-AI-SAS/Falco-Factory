# Falco Studio Copilot — integrated local operator

## Overview

Falco Studio now embeds the exported **Falco Studio Copilot** as a dark/mint floating assistant. It can be opened from the floating launcher or the left sidebar's **Falco Copilot** shortcut.

The integration uses a locally prepared 14-action v2.0 manifest. It is not active on the deployed Worker until the supplied `copilot/ACTIONS.json`, `WORKER_KNOWLEDGE.md`, and `WORKER_INSTRUCTIONS.md` are imported into `falco-studio-copilot` and deployed.

## Request architecture

```text
Falco Studio UI
  └─ Embedded Falco widget
       ├─ Falco client + action controller (frontend-kit-template)
       ├─ pinned 14-action v2.0 manifest (copilot/)
       └─ same-origin POST /api/copilot/chat
              ├─ requires X-Falco-Local-Token
              ├─ validates the bounded chat/action-result contract
              ├─ forwards only to the fixed Copilot Worker URL
              └─ returns a sanitized response/action proposal
```

The browser does not call the public Worker directly. This deliberately avoids browser CORS preflight and means the Studio local port does not need to be added to the Worker origin allowlist. The server-to-server request does not forward an `Origin` header.

The local Studio token is sent only to the same-origin local proxy. It is never forwarded to Cloudflare. Wrangler credentials remain in the local Studio process and are accessed only by existing authenticated local API routes.

## Action execution

After the v2.0 configuration is deployed, the Worker can propose one of the 14 pinned actions. The embedded widget validates the proposal against the manifest. The local action controller then invokes one fixed registered handler in `ui/copilot-actions.js`.

The handler calls existing local Studio API routes; it does not accept model-supplied URLs, HTTP methods, headers, shell commands, file paths, credentials, or arbitrary scripts.

The actions cover:

- Navigate to Create, Manage, or Cloudflare Connections.
- Prefill the Create form with a requested `falco-*` name and provider without generating files or deploying.
- List and verify Wrangler connections.
- List and inspect local projects.
- Discover and inspect `falco-*` Workers in an explicit Cloudflare account.
- Load an existing `falco-*` Worker into local Factory source.
- Compare a local project with its remote Cloudflare state.
- Read bounded local operation history.
- Generate, deploy, or update the current Create/Manage configuration.
- Delete a local project copy only.
- Start an isolated Test Lab Preview.

## Confirmation and boundaries

The widget presents an explicit confirmation card for every action marked `requiresConfirmation`. The new `studio.create.configure` action has confirmation because it changes the local Create form, but it does not generate files or deploy.

Additional target context is shown for operations that can create resources, deploy, load local source, or delete a local project.

- Deploy uses the currently selected Create account/profile and reuses the current Create form. The handler requires an exact `falco-*` Worker name match and an explicit Cloudflare account. A provider key, if present, is read from the Studio input and sent only to the local API; it is cleared after Studio accepts the job.
- Update requires the exact currently selected/loaded local project and actual unsaved Manage changes.
- Load imports a verified remote Worker into local Factory source; it does not change Cloudflare.
- Local deletion calls the existing revision-checked local deletion route. The deployed Cloudflare Worker is retained.
- Test Lab requires `FALCO_TEST_LAB_API_KEY` in the Studio process, checks eligibility, creates an isolated Preview, and may incur provider usage. It does not deploy production.
- Remote Cloudflare Worker deletion is not present in the action manifest or handler registry.
- Wrangler profile creation, deletion, reauthentication, secret rotation, account reassignment, KV rollback, traffic changes, and arbitrary filesystem/shell operations are not exposed.

A proposal is not an execution result. The widget sends the sanitized host result back to the Copilot Worker for explanation. If the handler result is uncertain, Studio reports it as unconfirmed and the user must inspect live state before retrying.

## Updating the Copilot manifest

`copilot/ACTIONS_MANIFEST.json` records the local v2.0 action contract. `copilot/actions.manifest.js` is the browser/server import used by the integration; `copilot/ACTIONS.json` is the importable array for the deployed Worker. If the deployed Worker action binding changes:

1. Export a fresh frontend kit from Manage whenever the deployed Worker action binding changes.
2. Compare the new manifest with `copilot/ACTIONS_MANIFEST.json`.
3. Update both the JSON provenance file and `copilot/actions.manifest.js`; keep the compact action JSON under 4,800 bytes.
4. Add or revise a deterministic handler in `ui/copilot-actions.js`.
5. Update tests.
6. Do not deploy a manifest that has actions without matching local handlers.

The local proxy canonicalizes and validates each returned action definition against this manifest before returning it to the widget.

## Testing

- `npm test` includes `tests/copilot.test.mjs`, which tests the static widget routes, local-token protection, fixed upstream URL, response sanitization, action-definition validation, all 14 handler registrations, explicit-account discovery, deployment target selection, local-only deletion, and Test Lab key gating.
- `npm run test:browser` should be run on a machine with the pinned Playwright dependency installed. The source-authoring environment may not have Playwright/browser binaries available.


## v2.0 configuration deployment

The prepared Worker configuration files are `copilot/ACTIONS.json`, `copilot/WORKER_KNOWLEDGE.md`, and `copilot/WORKER_INSTRUCTIONS.md`. Import them into the **falco-studio-copilot** project's Manage Actions, Knowledge, and Instructions fields, then review and deploy that exact project. The local source patch must also be installed so the new `studio.create.configure` action has a registered Studio handler. Do not install the config files into `falco-movens-admin`; that is a separate Worker.
