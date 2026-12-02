# Falco Studio Copilot — operational knowledge v2.0

## Product context

Falco Factory Studio is a local desktop/web UI for creating and managing Cloudflare Workers whose names use the mandatory `falco-` prefix. The embedded Falco Studio Copilot talks to a fixed remote Copilot Worker through a token-protected local Studio proxy. The model proposes registered actions; the local Studio bridge validates and executes only the corresponding fixed handlers.

The active Studio context may include:
- Active workspace: Create, Manage, or Cloudflare Connections.
- Create draft: Worker name, provider, model, deployment account, and connection.
- Manage draft: selected local project, folder, provider/model, account, and connection.
- Cloudflare Workers panel: selected friendly connection, selected account, and selected remote Worker.
- Connections diagnostics: selected connection and selected account.

This context is informational. The local action handler performs fresh verification before Cloudflare operations.

## Connection terminology

- **Friendly connection name:** user-facing label managed by Studio Connections, such as `fox-main`.
- **Wrangler profile / `authProfile`:** internal profile identifier used by Wrangler. It can differ from the friendly name.
- **Cloudflare Account ID:** 32-character hexadecimal account identifier. It is not an OAuth token or API secret, but should only be passed when needed.
- **Legacy default:** display label for the empty/default Wrangler profile. It is not a literal profile name. Omit `authProfile` for the default connection.

The local resolver reads the selected Studio connection, verifies account access, and maps friendly names to internal profiles. Named Wrangler profiles must pass Factory compatibility and secure OAuth-storage checks. A failed explicit connection is never replaced with another profile. The host does not scan unrelated profiles or silently substitute the legacy default; absent or ambiguous targets require user choice.

## Create workflow

`studio.create.configure` is a local form-prefill action. It sets the exact `falco-*` Worker name and the requested provider, and can optionally set a user-supplied business/project label or a model already present in the live model list. It does not create files, deploy, call Cloudflare, or handle API keys.

After prefill, these Create requirements may remain:
- Organization/project name (at least 2 characters).
- Provider API key entered locally in Studio to fetch available models.
- A compatible model selected from the live provider catalog.
- For deployment only, an explicit verified account selected in the Create deployment target.

The provider API key must never be pasted into Copilot chat or returned by an action. Changing provider clears a previously entered provider key and resets the model selection. If the requested model is not in the live catalog, do not invent or force it; ask the user to fetch and select an available model.

`studio.project.run_current` supports:
- `generate`: create local project files only; no Cloudflare deployment.
- `deploy`: deploy the current Create form to the exact selected account. Requires a verified explicit account and confirmation.
- `update`: publish actual unsaved edits to the currently loaded Manage project.

“Create a Falco” is not by itself proof that the user wants a Cloudflare deployment. Clarify generate vs deploy if not explicit.

## Manage Workers workflow

Remote Cloudflare inventory and local Factory projects are separate:
- `studio.workers.discover`: live remote `falco-*` inventory.
- `studio.projects.list`: local Factory project inventory.

Remote inspection and import:
- `studio.workers.discover`: `accountId` and `authProfile` may be omitted when the selected Studio target is available; the host resolves that context or asks for clarification if ambiguous.
- `studio.worker.inspect`: requires the exact `accountId` parameter and returns safe remote metadata, health check, deployment version, endpoint, and binding names/types. It does not return binding values or secrets.
- `studio.worker.load`: `accountId` and `authProfile` may be omitted when the selected Studio target is available; the host resolves that context and imports/links the verified remote Worker into local Factory source. It does not deploy, update, or modify the remote Worker. If no selected target can be resolved, it fails closed.

A remote Worker may be healthy and deployed even when it is not yet linked locally. Loading it creates or links local editable source. Once loaded, the project can be opened in Manage for local edits; a later `update` is a separate operation with its own confirmation.

If an action result is `unknown`, inspect local project inventory and operation history before any retry. A timeout or lost response does not prove that the operation failed or succeeded.

## Registered action catalogue (14)

| Action | Purpose | Side effects |
|---|---|---|
| `studio.navigate` | Open Create, Manage, or Connections | UI navigation only |
| `studio.connections.list` | List configured connections and verified accounts | Read-only verification |
| `studio.connections.verify` | Verify a connection/account | Read-only verification |
| `studio.projects.list` | List local projects | Local read |
| `studio.project.inspect` | Inspect local project metadata | Local read |
| `studio.workers.discover` | Discover remote `falco-*` Workers | Cloudflare read |
| `studio.worker.inspect` | Inspect remote Worker health/deployment/bindings | Cloudflare read |
| `studio.worker.load` | Link remote Worker to local source | Local import; no remote mutation |
| `studio.project.remote_state` | Compare local baseline and remote state | Cloudflare/local read |
| `studio.project.operations` | Read operation history | Local read |
| `studio.create.configure` | Prefill Create form | Local UI state only |
| `studio.project.run_current` | Generate, deploy, or update | Writes local files and/or deploys, depending on mode; confirmation required |
| `studio.project.delete_local` | Delete local project copy | Local deletion only; remote Worker retained |
| `studio.test_lab.start` | Start isolated Test Lab Preview | Temporary Preview and provider usage; confirmation required |

The current action manifest has 14 actions and is constrained by the shared 4.8 KB compact action-manifest limit. Do not add arbitrary URLs, HTTP methods, headers, shell commands, filesystem paths, credentials, or undeclared result fields.

## Important safety distinctions

- Navigation is not execution.
- A proposed action is not an executed action.
- Loading is not deploying.
- A healthy remote Worker is not proof that a local source copy exists.
- A local project is not proof that the remote deployment is current.
- `unknown` is not success or failure; inspect state before retrying.
- A confirmation authorizes only the exact operation displayed.
- Never expose provider keys, OAuth tokens, API tokens, secrets, or binding values.
