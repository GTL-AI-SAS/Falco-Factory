# Falco Factory v1.10.2 — Cloudflare Worker inspection dashboard

## Manage: Cloudflare Worker panel

Adds a collapsible Cloudflare Worker panel beside Selected Worker. It displays:

- Worker name, masked Account ID, Wrangler connection profile and local-source status
- Worker URL, creation date and last modified date from the account inventory
- Latest deployment ID, deployment timestamp/source, and active version traffic percentages
- Compatibility date/flags, usage model, observability setting, and binding names/types
- A read-only live `/health` check with HTTP status, response time, service and runtime version

The panel has a Refresh action and links to the Worker and health endpoint when a verified `workers.dev` subdomain is available. All values are rendered as text. Cloudflare binding values (including `secret_text` and `plain_text` contents) are never returned to the browser. API token/session data is never exposed. Settings and deployment endpoints may be unavailable independently; the UI reports partial diagnostics instead of hiding the health result.

## Panel layout

- All `details.side-panel` panels in Create and Manage start closed on a first visit.
- User open/closed choices are persisted locally in `localStorage` under `falco.studio.side-panels.v1`.
- The existing Selected Worker, Build Configuration, deployment logs, local snapshots, Live health and Test chat panels remain available and independently collapsible.
- Removes the simulated Assistant Preview from Create, along with its unused JavaScript updates and dedicated CSS.

## Safety and scope

This release changes Falco Studio UI, the local read-only inspection API, the shared browser/Worker action contract and the Worker runtime source template (runtime version 1.10.1). Existing deployed Workers remain untouched until the user explicitly chooses the normal verified runtime upgrade in Manage. Installing this patch does not deploy, edit, or delete any Cloudflare Worker, KV namespace, binding, secret or deployment.

## Validation

Run `npm test` for the core suite and `npm run test:browser` on a machine with the Playwright Chromium executable installed. The browser suite includes panel-collapse/persistence and Cloudflare inspection-panel coverage using a mocked Cloudflare adapter; no live Cloudflare account is required for that test.
