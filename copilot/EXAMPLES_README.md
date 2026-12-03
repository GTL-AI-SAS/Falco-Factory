# Falco Studio Copilot — Examples library 1.0.0

The file `examples.json` is the canonical, human-editable Release C demonstration library for the existing `falco-studio-copilot` Worker. It uses Release B schema 1.0. There are 90 distinct prompts, exactly five per each of the 18 use cases in `../falco-qa/falco-studio-copilot-v2/use-cases.json`. The sample identities, model identifiers, account IDs, profile labels, version IDs and `.example.invalid` endpoints are synthetic. They are **not** production configuration or credentials. Result fields match the sanitized public host contract (including flattened inventory text). The examples are behavioral demonstrations, not fine-tuning, real action history, a permission grant, or a replacement for the existing instructions.

## Design and safety

- 15 approved workflows have successful canonical action sequences and distinct alternatives for ambiguity, missing data, partial results or failures. Sensitive approved local prefill and remote-source linking demonstrate explicit approval and cancellation.
- 3 draft workflows (run current, delete local, Test Lab start) receive five demonstrations apiece of preparation, clarification, cancellation and safe refusal/recovery. The library contains **no** proposals for the three draft mutation actions. It leaves the original manifest and existing runtime permissions unchanged. It is not a new hard approval gate; host rules still govern all real actions. The original deployed instructions may still describe those draft operations. Do not rely on examples alone to prohibit them.
- The full remote-load workflow lists connections, verifies the exact account, discovers Workers, inspects the exact target and links locally only after a separate confirmation; it never changes the remote Worker. Already verified/inspected targets illustrate a shorter local-link request. Full local review uses inventory, configuration, remote comparison and history. The Create examples distinguish already-open Create from another tab, incomplete fields, declined confirmation and blocked navigation.
- Each demonstration has a unique ID, canonical use-case ID, tags, stage, a flat synthetic context, request, ordered action/results, final reply, lesson and outcome. Eleven entries require no action; eleven involve multiple steps. The library contains 106 illustrative steps (88 success, 12 error, 5 cancelled and 1 unknown), including 13 illustrative approved confirmations and five cancelled confirmations. Success of an API read is not automatically success of the requested operation: empty, incomplete and unavailable results are explained accurately.
- Prompts were authored separately from the benchmark, with different Worker names, synthetic accounts, examples of changed conditions and wording. Offline validation rejects exact normalized duplicates of the 18 live prompts, but overlapping concepts and canonical action order are expected. This is not a guarantee of statistical independence or generalization. The original benchmark and assertions have not been edited.

## Validate offline

From the Factory root on Windows:

```powershell
npm.cmd run falco:check-actions
npm.cmd run falco:check-examples
node --test tests/release-c.test.mjs
npm.cmd run falco:qa:core:v2
```

Validation checks the current canonical manifest, exact coverage, unique prompts, stage diversity, approved workflow sequence, confirmation/result compatibility, synthetic account identity, draft mutation exclusion and storage limits. The new tests also check deterministic retrieval, budget enforcement, full-library generation/read, checksum recovery and actual adapter request formatting with mocked provider HTTP responses. The retrieval probes are hand-written diagnostics, not a held-out model evaluation.

## Activate on the existing Copilot (explicit deployment only)

1. Ensure Factory is at Release B or C, and the actual `falco-studio-copilot` Worker is on runtime `1.11.2`, action protocol 3. If an upgrade is required, review the guarded runtime upgrade in Manage, verify the Cloudflare connection and account, and authorize only the intended Worker. Do not recreate the Worker or change its model, provider, credentials, origins or action manifest merely for this library.
2. Before enabling the library, consider collecting a fresh no-examples baseline with the existing live benchmark. This is an explicitly authorized production AI quota-consuming operation; see below. Keep provider/model, instructions, knowledge, actions, and evaluation inputs unchanged across comparison runs.
3. Open Manage, select the exact existing local Copilot project, verify the linked Worker/account and back up the source and settings. Expand **Examples**. Export any existing library before replacing it. Import `copilot/examples.json` (or the identical standalone download). Confirm 90 examples, 18 use cases, version 1.0.0, enabled, maximum 3 and budget 2,000 estimated tokens. If actual project content is larger than the provided reference files, check the storage meter before proceeding. If validation fails, do not overwrite the manifest or silently discard examples; reconcile the contract first.
4. Review the change preview. Only when ready to deploy, use the existing Manage Update operation for that exact account/Worker. This updates the library and its checksum, not a provider credential. A source patch or local file import alone is not activation on Cloudflare. Do not select another project or recreate the Worker. If a custom runtime or stale remote baseline blocks the operation, resolve that conflict rather than forcing an overwrite.
5. After a successful authorized update, verify `/health` is ok (runtime 1.11.2, protocol 3). Reload or inspect the deployed settings via Studio and confirm library count/version and hash. With existing telemetry enabled, `falco_chat` logs include selected IDs, score, estimated tokens, budget and retrieval duration. No example bodies are added to telemetry. If the result is unknown, reconcile local/remote state rather than retrying the update blindly.
6. To compare against no examples, disable retrieval in the same library and perform an authorized update. This retains the library without injecting it. Re-enable the same library for the treatment run. Release E now provides isolated local controlled experiments and aggregate reporting; it deliberately does not provide public or production request overrides. See [RELEASE_E.md](../RELEASE_E.md).

If you only want a local smoke test, create an independent project with no `--deploy` flag and an arbitrary non-production model label. Example from the Factory root:

```powershell
npm.cmd run falco:new -- --name falco-library-local --business "Library QA" --provider gemini --model test-model --actions ./copilot/ACTIONS.json --instructions ./copilot/WORKER_INSTRUCTIONS.md --faq ./copilot/WORKER_KNOWLEDGE.md --examples ./copilot/examples.json
```

This generates local source only, not a Cloudflare Worker. Do not reuse the production Worker name for this test or add `--deploy`.

## Real-model validation (not run in Release C)

When authorized, run `npm.cmd run falco:qa:live:v2`. The existing benchmark requires interactive exact Worker and PRODUCTION confirmations, a provider canary, minimum request spacing and a 60-request cap. Synthetic action results are returned without executing actual Studio handlers. Real provider usage and Worker counters are affected. Compare the fresh Release A/B no-examples baseline to enabled Examples using the same model and configuration; repeat in controlled conditions to account for stochastic variance. The historical 6/18 baseline predates lifecycle fixes and is not sufficient to isolate the library's impact. The deterministic retrieval probe passed 18/18, but does not measure live-model intelligence or prove operational success. No production deployment or real provider request was made for this release.
