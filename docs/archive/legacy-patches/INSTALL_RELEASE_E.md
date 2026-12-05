# Falco Factory v1.12.1 — Release E

Prefer the checksum-verified Release E surgical patch against Factory 1.12.0 (Release D). See [RELEASE_E.md](../../releases/RELEASE_E.md) for controlled experiments, safety boundaries, verification and interpretation.

1. Close Falco Studio; back up `.generated/`, `.falco-operations/`, `.falco-connections.json`, `.falco-test-lab/` and other local project data.
2. Extract the patch separately; from the repository root run `node "C:\path\to\patch\apply-release-e.mjs" .`.
3. Run `npm.cmd run falco:qa:experiment:test`, `npm.cmd run falco:qa:core:v2`, and `npm.cmd run falco:check-examples`.
4. Open Studio normally. Select the saved `falco-studio-copilot` project; under Test Lab choose Intelligence experiments. Start with a plan-only command; see Release E for exact commands and how to set a dedicated test key securely.

The full archive is a clean source release, not a local project-data backup. Apply earlier patches in order if you are not on Release D. No production deployment is needed for Release E; the Worker runtime remains 1.12.0. Existing Workers still need the authorized Release D runtime upgrade to use fallback, and Release C examples must be explicitly activated if desired on production. Do not recreate the existing Copilot.
