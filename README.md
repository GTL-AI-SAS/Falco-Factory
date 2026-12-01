# Falco Factory v1.10.4

Storage threshold audio cues, provider-calculated token usage, a four-part token composition graph, model input-limit meter, and Create Action manifest header alignment.

**Baseline:** v1.10.0 Shared Storage Budget patch.

See [INSTALL.md](INSTALL.md) for the v1.10.4 direct-overlay installation instructions.

## Falco Studio Copilot — embedded operator

- Embeds the exported `falco-studio-copilot` assistant as a dark/mint floating widget with a left-sidebar shortcut.
- Uses the pinned 13-action manifest from the supplied frontend-kit export and registers deterministic handlers for the existing Studio API.
- Routes browser chat through a same-origin, local-token-protected proxy to the fixed public Copilot Worker endpoint. The browser does not call the Worker directly, so Studio does not depend on adding its random local port to the Worker CORS allowlist.
- Keeps Wrangler credentials and provider API keys out of the assistant request. Provider keys are used only by existing local Studio operations.
- Requires confirmation for deployments, local project deletion, Worker loading, and Test Lab Preview creation. Remote Worker deletion and arbitrary HTTP/shell/filesystem actions are not exposed.

See [Falco Studio Copilot integration](docs/FALCO_STUDIO_COPILOT.md) for architecture, handler mapping, safety boundaries and tests.

Cloudflare remote actions resolve existing Studio Connections automatically, including friendly connection names such as `fox-main`; ambiguous targets fail closed rather than asking for Wrangler profile names. See [connection resolution instructions](copilot/CONNECTION_RESOLUTION_INSTRUCTIONS.md) for the matching deployed-Worker prompt update.


## v1.10.4 — Manual local project deletion

- Adds a trash-can control beside each project in the Local Projects sidebar.
- Requires typing the exact project name and confirming in a dedicated dialog.
- Warns when deleting the currently open project with unsaved editor changes.
- Deletes only local source and project snapshots. It never contacts Cloudflare or modifies the deployed Worker.
- Removes project operation records only when no other local project shares that Worker name.
- Refuses deletion during active operations, authentication, Test Lab sessions, active project locks or pending recovery transactions.

See [v1.10.4 release notes](docs/releases/RELEASE_NOTES_v1.10.4.md) and [upgrade guide](docs/upgrades/UPGRADE_v1.10.4.md).

## v1.10.3 — Dedicated Cloudflare Connections workspace

- Adds a dedicated **Cloudflare connections** workspace in the sidebar, following FOX Factory's working Connections tab and using Falco's existing authenticated local API and project-assignment engine.
- Checks the installed Wrangler version and CLI entry point before profile discovery; surfaces sanitized profile-discovery diagnostics without exposing credentials.
- Refreshes and verifies profiles, summarizes verified identities and accessible accounts, shows account IDs and Workers Scripts read verification, and supports copying account IDs.
- Adds per-profile account selection, verified default-account saving, friendly-name changes, OAuth reauthentication with an explicit shared-credential warning, and cancellable browser authorization.
- New profiles created in Falco use the `falco-` namespace. Existing Wrangler profiles remain discoverable and usable without renaming.
- Removes profile deletion from the Studio API and UI because Wrangler credentials are shared with FOX and other local applications. Cloudflare resources and existing project assignments are never changed by profile management.
- Keeps credentials inside Wrangler's encrypted OS storage. Falco stores only friendly names and verification timestamps in `.falco-connections.json`; FOX metadata remains separate in `.fox-connections.json`.
- Preserves the existing Create / Manage selectors, account-specific project assignment, and remote Worker discovery behavior.

See [v1.10.3 release notes](docs/releases/RELEASE_NOTES_v1.10.3.md) and [upgrade guide](docs/upgrades/UPGRADE_v1.10.3.md).

## v1.10.2 — Cloudflare Worker inspection dashboard and collapsible panels

- Adds a read-only Cloudflare Worker inspection panel beside Selected Worker in Manage. It shows account/connection identity, Worker URL, Cloudflare creation/modification dates, latest deployment and active traffic versions, runtime compatibility settings, binding names/types, and a live `/health` result with latency and runtime version.
- Worker inspection uses an account-scoped Cloudflare session and allowlisted metadata. It never returns binding values, action JSON, secrets, or credentials. Optional settings/deployment metadata failures degrade to partial diagnostics; a health check is read-only.
- Adds refresh controls and safe links to the Worker and its health endpoint.
- All optional side panels in Create and Manage start collapsed on a first visit. Open/closed preferences are saved locally per panel and restored on subsequent visits. Existing explicit actions may still reveal a relevant panel (for example, the deployment log after a build).
- Removes the simulated Assistant Preview from Create and removes its unused DOM updates and styles.
- Synchronizes the browser and Worker action-contract source, including the script-aware token estimator required by Studio; the Worker source runtime template advances to 1.10.1. Existing deployed Workers are not upgraded automatically.
- Installing the patch does not deploy, upgrade, or mutate any Cloudflare Worker.

See [v1.10.2 release notes](docs/releases/RELEASE_NOTES_v1.10.2.md) and [upgrade guide](docs/upgrades/UPGRADE_v1.10.2.md).

## v1.10.1 — Audio thresholds and token context visualization

Distinct audio cues mark 80% and 100% shared storage usage and 80% and 100% of the model's maximum input limit. Token usage is provider-measured after editing pauses (or on demand) and visualized against the maximum input limit when provider metadata is available. The previous arbitrary 8k/16k token warning bands have been removed. See [release notes](docs/releases/RELEASE_NOTES_v1.10.1.md).
