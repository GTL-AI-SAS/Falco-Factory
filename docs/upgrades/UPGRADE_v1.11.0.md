# Upgrade to Falco Factory v1.11.0

1. Stop Falco Studio.
2. Back up the current repository and local project directory.
3. Apply the v1.11.0 source files or replace the repository with the complete v1.11.0 package.
4. Run `npm test`.
5. Run `node falco-qa/cli.mjs validate --worker falco-studio-copilot`.
6. Run `node falco-qa/cli.mjs contract --worker falco-studio-copilot` and `node falco-qa/cli.mjs simulate --worker falco-studio-copilot`.
7. Start Studio and re-export frontend kits when needed. The exporter reads `/health` and selects protocol v3 only when the deployed Worker advertises `actionProtocolVersion: 3`; otherwise the kit remains on protocol v2.

Existing deployed Workers are not upgraded automatically. To enable sequential action continuation for a Worker, use the normal guarded runtime update/deployment workflow and re-export its frontend kit afterward. Do not deploy as part of this source upgrade unless explicitly intended.

For `falco-studio-copilot`, the source now contains 14 synchronized actions, including `studio.create.configure`, plus `copilot/WORKFLOW_INSTRUCTIONS_APPENDIX.md` and `copilot/WORKFLOW_KNOWLEDGE_APPENDIX.md`. Append these rules to the deployed Worker configuration and update its Actions manifest through the normal guarded Worker workflow. The local Studio proxy checks the Worker `/health` capability; it continues using protocol v2 until the deployed Worker reports `actionProtocolVersion: 3`. Restart Studio after upgrading the Worker so the cached capability is re-detected.

Each exported frontend kit now contains `falco-qa/`. Keep it in the host application's repository. Review draft use cases and create host-specific browser tests before marking use cases approved. Live tests remain disabled until a staging or isolated endpoint is deliberately configured.
