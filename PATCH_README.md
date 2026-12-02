# Falco Factory v1.11.5 — Production reasoning QA opt-in

This release adds an explicit production-only authorization path for the Copilot's 18-case real-model reasoning benchmark. It requires `--allow-production`, `--confirm-live`, typing the exact Worker name and `PRODUCTION`, the exact canonical endpoint, protocol v3, suite `use-cases`, and a maximum 60-request budget. Action results remain synthetic; no Studio handlers or Cloudflare mutations are invoked.

## Install
1. Close Falco Studio.
2. Back up the repository and local project data.
3. Extract the complete v1.11.5 ZIP into the repository root.
4. Preserve local connection and Test Lab data; these are excluded from the release ZIP.
5. Run `npm test`.

No Cloudflare Worker deployment or provider call is part of installation. Live model calls occur only when the explicit QA command is run.
