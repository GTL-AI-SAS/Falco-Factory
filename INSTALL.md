# Falco Factory v1.11.5 — Copilot integration QA update

1. Close Falco Studio.
2. Back up the repository and local project data, especially `.generated/`, `.falco-operations/`, `.falco-connections.json` and `.falco-test-lab/`.
3. Extract the release ZIP into the Falco Factory repository root (the folder containing `package.json`).
4. Preserve local project data and connection configuration; they are intentionally excluded from the release ZIP.
5. Run `npm test`.

The new Copilot was already created through Falco Studio as `falco-studio-copilot`. It reuses the exact name of the previous deployment, which the owner deleted before recreation. The `v2` label refers only to this repository's integration/QA package revision. Do not create another Worker. See `INSTALL_COPILOT_V2.md` and `falco-qa/falco-studio-copilot-v2/tests/live/README.md` for verification and test instructions. This source update does not deploy or modify any Cloudflare Worker.
