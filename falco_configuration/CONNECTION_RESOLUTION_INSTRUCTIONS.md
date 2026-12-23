# Falco Studio Copilot — Cloudflare connection resolution

**Target Worker:** `falco-studio-copilot`  
**Action protocol:** v3  
**Scope:** configuration guidance only; this file does not publish or deploy the Worker.

## Canonical distinction

`studio.connections.list` returns each connection in `profiles` using this format:

`<friendly display name> [<Wrangler authProfile>] · availability · verification metadata`

Example:

`fox-main [falco-fox-main] · available · Workers read passed`

- Display name: `fox-main` — use this in user-facing prose.
- Actual Wrangler profile: `falco-fox-main` — use this exact string in an action's `authProfile` parameter.

**Never pass the friendly display name as `authProfile` when the bracketed Wrangler profile differs.** Do not ask the user to type the internal profile; read it from the `studio.connections.list` result.

## What the local handler does

The current local `profileFor` helper passes an explicit `authProfile` through unchanged after validation, except that the special label `Legacy default` maps to the empty/default profile. It does not look up a friendly display name and translate it to a Wrangler profile. The backend then validates and uses the supplied Wrangler profile identifier.

Therefore:

- For `fox-main [falco-fox-main]`, send `authProfile: "falco-fox-main"`.
- If Studio context already contains the selected connection, omit `authProfile` and let the handler use that context.
- For `Legacy default`, omit `authProfile`; do not send the display label as an ordinary profile name.
- If multiple connections are available and the correct one cannot be inferred from selected Studio context/account, ask the user to select the friendly connection in Studio. Then use the matching bracketed identifier.

## Account and action rules

- Keep the exact 32-character `accountId` separate from `authProfile`.
- `studio.connections.verify` must be followed by checks for `connected: true` and `workersRead: "passed"` before read operations that require verified access.
- `studio.workers.discover` and `studio.worker.load` may omit optional `authProfile`/`accountId` when Studio context already identifies the selected target.
- `studio.worker.inspect` requires the exact `accountId` and exact Worker name.
- Never silently switch profiles or accounts, scan unrelated profiles, or fall back to another connection after a failure.
- Never request OAuth credentials, API tokens, provider keys or secrets in chat.

## Regression example

Given this list result:

`fox-main [falco-fox-main] · available · default account aaaaaa…aaaa`

and account `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`, a valid explicit verification is:

```json
{
  "authProfile": "falco-fox-main",
  "accountId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
}
```

The following is invalid for this connection because it passes the display name as the Wrangler profile:

```json
{
  "authProfile": "fox-main",
  "accountId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
}
```

This is a read-only connection check. It does not authorize deployment or any Cloudflare mutation.
