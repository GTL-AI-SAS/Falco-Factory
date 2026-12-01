# Falco Factory v1.10.4 — Cloudflare connection-resolution patch

1. Close Falco Studio completely.
2. Back up the current Falco Factory repository. Preserve `.falco-connections.json`, `.generated/`, `.falco-operations/`, and any local projects.
3. Extract this patch ZIP into the repository root (the folder containing `package.json`). Allow the included files to be replaced.
4. Restart Falco Studio with the existing launcher. No dependency reinstall or Wrangler reauthentication is required.
5. Separately update the deployed `falco-studio-copilot` Worker's Instructions/Knowledge using `copilot/CONNECTION_RESOLUTION_INSTRUCTIONS.md`. The local patch cannot change the deployed Worker's prompt by itself.

The patch does not create or delete Wrangler profiles, modify Cloudflare account settings, deploy Workers, or change any remote Worker. It only improves how the local Studio bridge selects and verifies existing connections before remote read/import operations.

Run `npm test` after installation if you want to repeat the local automated validation.
