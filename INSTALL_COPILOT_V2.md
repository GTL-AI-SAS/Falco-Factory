# Falco Studio Copilot v2.0 — installation and deployment

This update has two parts. Both are required for the new Create form action to work:

1. **Local Falco Factory bridge patch:** registers and executes `studio.create.configure`, resolves Cloudflare connection/account context, and validates the 14-action contract.
2. **Deployed `falco-studio-copilot` configuration:** publishes the matching Actions, Knowledge, and Instructions to the remote Copilot Worker.

## A. Install the local bridge patch

1. Close Falco Studio completely.
2. Back up the current Factory repository. Preserve `.falco-connections.json`, `.generated/`, `.falco-operations/`, local projects, and any local changes.
3. Extract the supplied `Falco-Factory-v1.10.4-Copilot-Bridge-v2-Patch.zip` into the repository root (the folder containing `package.json`), allowing the listed source files to be replaced.
4. Restart Studio with the existing launcher.
5. From the repository root, run `npm test` if you want to repeat the validation. The prepared source passed 337 tests: 336 passed, 1 skipped, 0 failed.

The patch does not include or replace `.falco-connections.json`, provider keys, Wrangler credentials, generated projects, or operation history. It does not deploy or change any Cloudflare Worker by itself.

## B. Update the deployed Copilot Worker

**Important:** Apply these three configuration files to `falco-studio-copilot`, not to `falco-movens-admin` or another Falco Worker.

1. In Studio, open Manage Workers and confirm that the selected local project is exactly `falco-studio-copilot`.
2. The earlier `studio.worker.load` attempt for `falco-studio-copilot` returned `unknown`; do not assume it loaded. Check `studio.projects.list` / the local project list first. If it is not linked locally, select the remote `falco-studio-copilot` Worker and load it. Loading is a local import and does not modify Cloudflare.
3. In Manage, import:
   - `copilot/ACTIONS.json` into **Actions**.
   - `copilot/WORKER_KNOWLEDGE.md` into **Knowledge**.
   - `copilot/WORKER_INSTRUCTIONS.md` into **Instructions**.
4. Review the three fields and confirm the project identity and Cloudflare deployment target are for `falco-studio-copilot`.
5. Save & Deploy that project. This is the step that updates the remote Copilot Worker. Preserve the existing provider credential; never paste a provider key into Copilot chat or these files.

The Actions file contains 14 definitions and normalizes to 4,307 bytes, below Falco's 4,800-byte compact action-manifest limit. The new action is not available on the deployed Worker until this step is completed.

## C. Acceptance tests in Studio

### Create form

Ask: `Create falco-test-final-2 with Gemini.`

Expected:
- Copilot navigates to Create if needed.
- It proposes `studio.create.configure` and, after confirmation, fills the Worker name and Gemini provider.
- It does not generate files or deploy.
- It explains that the user must enter the Gemini key locally, fetch the live model list, select a model, and provide the organization/project name if blank.
- It asks whether to generate local files or deploy only if the requested outcome is still ambiguous.

### Manage Workers and connection reuse

Ask: `Load falco-movens-admin locally.`

Expected:
- Copilot uses the currently selected Cloudflare Workers panel target when available.
- It does not ask for an internal Wrangler profile or Account ID if Studio can resolve them.
- If there is one verified match, it proceeds to the existing load confirmation.
- After confirmation, it links local source only; the remote Worker is not deployed or modified.

### Unknown result

If an operation returns `unknown`, Copilot must inspect local project inventory and operation history before suggesting a retry. It must not retry automatically.

## D. Rollback

If the local bridge causes a regression, close Studio and restore the backed-up versions of the source files replaced by the patch. The deployed Worker configuration is separate: restore the prior Actions, Knowledge, and Instructions values in Manage and deploy only if you intentionally want to roll back the remote Copilot configuration.
