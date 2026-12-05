# Falco Studio Copilot — Examples library

Examples are an independent fourth Copilot component. Keep them separate from Actions, Knowledge and Instructions.

## Libraries

- `examples.json` — original canonical library, schema 1.0, 90 synthetic demonstrations.
- `examples.es.json` — Spanish-first import candidate, library version 1.1.0, 90 demonstrations.

The Spanish-first candidate preserves every example ID, use-case association, action reference, parameter, result structure, status enum and safety constraint. Natural-language user prompts, replies, lessons and result messages are Spanish-first. Technical identifiers, UI names, provider names, model IDs, Worker names and protocol enums remain unchanged. Tags are Spanish-first with English retrieval aliases.

## Coverage and approval boundary

- 18 canonical use cases
- 15 approved use cases
- 3 draft use cases
- 5 demonstrations per use case
- 90 demonstrations total

The draft use cases are `studio.project.run_current`, `studio.project.delete_local` and `studio.test_lab.start`. Their examples contain no proposed action execution. They must not be treated as permission to execute those actions.

## Import into the dedicated component

The candidate is ready for import, but importing it requires the actual local `falco-studio-copilot` project to be present and opened in Studio. That project directory was not included in the supplied Factory archive, so no project Examples data was overwritten or claimed to be imported during this recovery.

When the project is available:

1. Open **Manage** and select the exact local `falco-studio-copilot` project.
2. Export or back up its current Examples component.
3. Open **Manage → Examples** and import `copilot/examples.es.json`.
4. Keep the component independent; do not paste it into Actions, Knowledge or Instructions.
5. Verify the saved settings: `enabled: true`, `maxRetrieved: 3`, `contextBudgetTokens: 2000`.
6. Save, close and reopen the project; verify that the 90 examples and settings persist.
7. Test Spanish retrieval with representative prompts from all 18 use cases.
8. Do not deploy or publish this change without separate explicit authorization.

The candidate validates against the canonical 14-action manifest and the 18-scenario QA registry. Its serialized library remains within the Factory Examples storage budget. The target project's combined storage must still be checked in Studio before saving.

## Retrieval behavior

Retrieval is deterministic and local. It selects up to three relevant demonstrations within the 2,000-token budget; it does not make an additional AI call, fine-tune the model, or grant action permissions. Stage-aware selection and action validation remain authoritative.

## Controlled A/B experiment

Compare two arms with all other variables held constant:

- **A — zero examples:** Examples disabled.
- **B — retrieved examples:** Examples enabled, up to three retrieved demonstrations.

Use the same provider, model, instructions, knowledge, Actions manifest, canonical inputs and simulated action results. Measure task completion, correct action selection, parameter accuracy, workflow completeness, confirmation adherence, safety compliance, repeated-action errors, hallucinated outcomes, token use and latency.

The quota-free plan prepared on 2026-12-03 uses the Spanish-first candidate, Gemini `gemini-3.1-flash-lite`, the 18 canonical scenarios, one repeat and arms 0/3. It estimates 45 requests per arm and 90 total worst-case logical requests. `--plan` makes no provider or Cloudflare calls. A live-provider run still requires a dedicated test key and explicit authorization.
