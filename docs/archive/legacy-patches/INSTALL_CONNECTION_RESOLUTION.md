# Falco Factory — Copilot connection resolution update

1. Close Falco Studio completely.
2. Back up the repository and preserve `.falco-connections.json`, `.generated/`, `.falco-operations/`, `.falco-test-lab/`, and local projects.
3. Apply the source update to the repository root (the folder containing `package.json`).
4. Restart Falco Studio.
5. The new Copilot already exists in Studio as `falco-studio-copilot` (the same Worker name as the deleted previous deployment). Apply `copilot/CONNECTION_RESOLUTION_INSTRUCTIONS.md` to this recreated Worker's Instructions/Knowledge only. Do not create a `-v2` Worker.

The local bridge uses the selected Studio connection/account context for Worker discovery and local loading. It fails closed if the selected target is absent or ambiguous. `studio.worker.inspect` still requires an exact account ID. No default account or unrelated Wrangler profile is silently substituted.

This source update does not create/delete Wrangler profiles, modify Cloudflare account settings, deploy Workers, or change any remote Worker. Run `npm run falco:qa:core:v2` to repeat deterministic validation.
