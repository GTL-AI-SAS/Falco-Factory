# Upgrade to Falco Factory v1.11.2

1. Close Studio and back up the repository, local projects, credentials metadata and existing QA/discovery files.
2. Extract the full v1.11.2 release into the repository root. Preserve `.generated/`, `.falco-connections.json`, `.falco-operations/` and any local customizations.
3. Run `npm test`.
4. Validate the current Copilot QA/discovery package:

   ```bash
   node falco-qa/cli.mjs validate --worker falco-studio-copilot
   ```

5. Review `falco-qa/falco-studio-copilot/discovery/discovery-catalog.json` and `discovery-notes.md`. The catalog is a retrospective legacy backfill of existing QA use cases, not fresh stakeholder research. All discovery candidates remain draft and the overall review decision is pending.
6. For future Falcos, preserve `USE_CASE_DISCOVERY_AGENT.md` and complete the `discovery/` artifacts before implementation. Pause for human scope approval, then map accepted discovery IDs to canonical `UC-*` cases.
7. Run contract and deterministic simulation suites explicitly when needed. They do not call AI providers. Live evaluations remain behind the existing explicit interactive budget gate.

This is a Factory/Integration Kit source update only. No Cloudflare Worker deployment is required or performed.
