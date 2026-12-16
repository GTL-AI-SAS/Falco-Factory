# Release AA — Falco Factory 1.12.23: Live qualification diagnosis and cancellation quality

## Delivered

- Live AI Qualification now records a bounded, redacted action trace for failed scenarios: proposed action IDs, safe parameter summaries, confirmation decisions, simulated result statuses and a short sanitized final-reply excerpt.
- Failed scenario events include a diagnostic category/stage and stable assertion failure codes. The Qualification UI surfaces these details in the provider activity timeline and the sanitized JSON export.
- Full prompts, full completions, account IDs, connection profile names, API keys, tokens and raw provider error bodies remain excluded. Diagnostics are local qualification events, not Cloudflare Observability records.
- Replaced brittle literal `replyIncludes: ["cancel"]` checks across all seven live cancellation cases with semantic `cancellation` and `no_side_effects` assertions.
- Added strict English/Spanish cancellation and no-side-effect checks while retaining exact action ID, argument and simulated-status validation. Continuing after a cancelled action remains a hard failure.
- Bumped the Spanish Examples library to v1.1.2 and updated the Spanish Copilot instructions and the two directly relevant examples to match the live test arguments: selected account context means `studio.worker.load` sends only `workerName`; Create includes all explicitly supplied fields.
- Included the live qualification CLI, assertion evaluator and diagnostic normalizer in the candidate fingerprint.

## Safety and scope

- No Cloudflare calls, deployments, Worker mutations or provider requests were added.
- No provider timeouts, pacing intervals, retry policy or request caps were changed.
- A semantic assertion does not weaken action safety: a cancelled action must still produce a `cancelled` result, and any follow-on action after cancellation fails the scenario.
- This release does not certify production readiness. The two previous live failures must be rerun against the deployed Copilot to verify the configuration improvements.
