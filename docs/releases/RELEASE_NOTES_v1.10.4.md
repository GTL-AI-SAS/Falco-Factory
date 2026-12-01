# Falco Factory v1.10.4 — Manual local project deletion

## Local-only delete control

Each item in the Local Projects sidebar now has a separate trash button. The project-open button and delete button are siblings, so deleting cannot accidentally open the project.

Selecting the trash button opens a confirmation dialog showing the project name and provider. The user must type the exact Worker name before the destructive action is enabled. If the project is open and has unsaved editor changes, the dialog explicitly warns that those local edits will also be discarded.

The dialog clearly states that deletion affects only this computer. It does not call Cloudflare, does not delete or modify the deployed Worker, and does not remove Wrangler authentication profiles, connection metadata, other local projects, or Cloudflare resources.

## Backend safeguards

- Local deletion requires the Studio local-request token, exact project name, exact typed confirmation and the current project revision.
- The server refuses deletion while another Factory operation, Cloudflare mutation, authentication operation or Test Lab session is active.
- The existing project deletion preflight verifies the generated Falco marker, safe project path, project lock and pending recovery transaction.
- Account matching is optional only for this manual local-only path. The existing stale-remote cleanup path still supplies and strictly checks its expected Cloudflare Account ID.
- Project operation history is removed only when no other local project uses the same Worker name. Unsafe operation-history paths block deletion.
- The API response explicitly confirms `remoteResourcesChanged: false` and `cloudflareWorkerRetained: true`.

## Validation

See the v1.10.4 test run for local deletion, stale revisions, missing confirmation, busy-operation rejection, local history cleanup and Cloudflare non-interaction.
