# Falco Factory v1.10.3 — Cloudflare Connections workspace

## Dedicated Connections tab

Adds a dedicated **Cloudflare connections** workspace to the left navigation, based on FOX Factory's working Connections tab. The tab uses Falco's existing connection manager and does not introduce a second Wrangler credential store.

### Included functionality

- Wrangler installation status: exact pinned version, actual CLI entry point, Node version and platform.
- Profile discovery with sanitized, useful Wrangler diagnostics. Credential-like values and bearer tokens are redacted before display.
- Refresh and verify all available profiles, with cancellable browser OAuth operations.
- Summary of verified identities and accessible Cloudflare accounts.
- Account cards showing full account IDs, Workers Scripts read status, last successful verification, assigned Falco projects and copy-ID actions.
- Explicit per-profile account selection, verified default-account saving, friendly connection names and reauthentication.
- Reauthentication confirmation explains that Wrangler credentials are shared with FOX and other applications using the same profile.
- New Falco-created Wrangler profiles use the `falco-` prefix. Existing profiles retain their names and assignments.

## Security and compatibility

- Credentials remain in Wrangler's encrypted OS credential storage. `.falco-connections.json` stores non-secret metadata only; `.fox-connections.json` remains FOX-owned.
- The Studio API no longer exposes a Wrangler profile deletion endpoint. Removing a shared profile from one Factory could break the other application; profile deletion must be handled deliberately outside the Connections tab.
- No Cloudflare Worker, KV namespace, deployment, secret, project assignment or remote resource is modified by opening or refreshing Connections.
- Existing Create and Manage connection selectors continue to work with the same profile/account assignments.

## Validation

- Added tests for connection state aggregation, selected-account Workers read verification, Wrangler version/CLI detection and redacted profile-discovery errors.
- Updated browser coverage for the dedicated tab, account verification, `falco-` profile creation, reauthentication confirmation and mobile layout.
- Live Windows OAuth and real Cloudflare account access still require validation on the user's machine.
