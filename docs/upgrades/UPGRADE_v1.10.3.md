# Upgrade to Falco Factory v1.10.3

1. Close Falco Studio.
2. Back up the repository, especially `.falco-connections.json`, `.generated/` and `.falco-operations/`.
3. Extract the v1.10.3 patch ZIP directly into the repository root (the folder containing `package.json`) and allow the included files to be replaced.
4. Restart Studio with `main.cmd` or `Falco Studio.exe`.
5. Open **Cloudflare connections** in the left sidebar and choose **Refresh & verify accounts**.

No dependency reinstall is required; Wrangler remains pinned to 4.166.0.

## Profile behavior

- Existing Wrangler profiles and saved Falco project assignments are preserved.
- Newly created profiles from Falco use the `falco-` prefix. FOX-created `fox-` profiles remain visible and usable.
- Wrangler OAuth credentials are shared across Falco and FOX and remain in encrypted OS credential storage.
- The Connections workspace intentionally has no delete-profile action or delete API. Do not delete a shared Wrangler profile from one application without checking its use by the other.
- Renaming a connection changes only Falco's friendly display metadata. Saving a default account verifies Workers Scripts read access for that account.
- Reauthentication replaces the shared Wrangler credential for that profile; the UI asks for confirmation first.

No Cloudflare Worker or remote resource is changed by refreshing, verifying, renaming or opening the Connections workspace.
