# Falco Factory v1.10.1 — Storage sounds and token UX

This patch is designed for a local Falco Factory checkout already updated to **v1.10.0 — Shared Storage Budget**.

## What changes

- Plays a short, distinct cue when shared Instructions + Knowledge storage crosses 80% and 100%.
- Adds separate token-limit cues at 80% and 100% of the selected model's maximum input limit.
- Replaces the old fixed 8k/16k token warning bands with a live script-aware estimate and provider-calculated counts.
- Automatically refreshes the provider count 1.5 seconds after editing pauses; a manual refresh button is also available.
- Adds a four-part token composition graphic: Falco base prompt, Instructions, Knowledge and Actions.
- Adds a percentage meter against the model's maximum input limit when the provider catalog exposes that limit.
- Aligns the Create Action manifest title + JSON badge on the left and the Import control on the right.

## Install

1. Close Falco Studio.
2. Back up your local repository.
3. Extract this ZIP into the repository root, next to `package.json`.
4. In PowerShell, run the compatibility check:

   ```powershell
   node .\apply-storage-ux-patch.mjs --check
   ```

5. If the check succeeds, apply the patch:

   ```powershell
   node .\apply-storage-ux-patch.mjs
   ```

6. Run the repository test suite and browser tests:

   ```powershell
   npm test
   npm run test:browser
   ```

7. Restart Falco Studio using your normal launcher.

The installer is source-aware, makes a backup of each modified file in your system temp directory, and rolls back its writes if an installation step fails. Running it again after a successful install is safe; it reports that v1.10.1 is already installed.

## Token measurement behavior

- A provider API key and a selected model are required for provider-calculated counts. Without them, the live estimate and composition graphic remain available.
- In Manage, enter the provider key in the existing provider-key field and fetch/select the model to enable provider measurement. The count feature does not save the key.
- Measurement calls the provider's token-count endpoint; it does not generate an assistant response. The key is used for that request only and is not written to project settings or logged by this route.
- The provider-calculated count covers Falco's static prompt and action definitions. It does not include a future customer's message, chat history or generated output. The composition segments are approximate; the total is provider-calculated.
- The percentage compares the measured static prompt with the model's maximum input limit. It is not a prediction of the full future request.
- Context/input limits are taken from provider model metadata where available. OpenAI limits are mapped for the documented GPT-5.4, GPT-5.5, GPT-6.2 Astra and GPT-6.2 Sol model families. If a model's input limit is unknown, the count and composition still display, but the percentage meter and token-threshold sounds are unavailable.
- Token cues play after a provider measurement crosses 80% or 100%. Storage cues play when the shared storage crosses 80% or 100%. Initial project load does not play a threshold cue; cues play on a new crossing. Existing Studio sound preferences are respected.

## Scope and safety

- This is a Studio/package and frontend-kit update. The Worker runtime templates and runtime version are unchanged.
- No Cloudflare Workers, KV namespaces, deployments, secrets or remote settings are modified by the installer.
- The installer does not create a Git commit or push a branch.
- Full repository and real Cloudflare/browser E2E validation should be run on your local checkout after installation.
