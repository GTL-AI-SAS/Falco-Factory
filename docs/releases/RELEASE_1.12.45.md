# Factory 1.12.45 / Release AW — Live AI retry and recovery reliability

## Summary

Hardens the Live AI Qualification request loop after the v1.12.43 run demonstrated a repeatable stop: Gemini returned HTTP 200 at the provider transport layer, but the Worker exhausted its action-schema repair and fallback path and returned `provider_invalid_response` or `provider_empty_response`. The runner immediately interrupted the scenario instead of making one bounded fresh chat attempt.

This release separates provider transport retries, invalid model-response retries, scenario-quality retries and run checkpoint/resume. It does not weaken qualification assertions or turn an invalid response into a PASS.

## Changes

- Keeps the existing two bounded retries for transient provider transport/availability errors.
- Adds exactly **one** bounded retry of the same side-effect-free Worker chat request after `provider_invalid_response` or `provider_empty_response`, which is emitted only after the Worker has exhausted its own schema-repair/fallback path.
- The model-response retry does not increment `scenarioAttempt`, alter scenario attempt history, replay a host action, or change a scenario outcome. Live qualification uses simulated action results; only the model chat request is repeated.
- All repeated Worker requests and underlying provider HTTP attempts remain counted against the existing cumulative request cap and checkpoint accounting.
- Handles thrown provider/scheduler transport errors through the same bounded retry policy and ensures exhausted provider errors retain a provider source for checkpoint recovery.
- Adds a separate `provider_response_retry_scheduled` timeline event so the UI distinguishes invalid model output from transport failure.
- Removes stale duplicate root-level copies of `docs/DOMAIN_PATH_MIGRATION.md`, `docs/RELEASE_L_CANDIDATE.md` and `falco-qa/archive/falco-studio-copilot-legacy-root`; their canonical copies remain in the architecture/archive locations.

## Resume compatibility note

The supplied interrupted run `e56b9145-2785-4149-9486-cbc06c3218c3` was executed under Factory **1.12.43**. It had already restored 15 completed scenarios from its checkpoint and continued into scenario 16. That demonstrates that checkpoint restoration was functioning in that execution.

Factory 1.12.44 then changed the Studio UI source and the formal configuration package. The candidate fingerprint therefore changed, and the formal manual suite changed from ten to eight acceptance checks. The 1.12.43 checkpoint is intentionally not compatible with the 1.12.44/1.12.45 candidate. Do not bypass that fingerprint check. Install the current source, import the canonical `falco_configuration/TESTS.json`, rerun Technical, then start a fresh Live AI run.

For interruptions created under the same 1.12.45 candidate, the checkpoint continues to preserve completed PASS/FAIL/INCONCLUSIVE outcomes and the interrupted scenario for repeated resume.

## Validation

- `npm test`: **716 passed, 0 failed, 1 skipped** (717 total).
- `npm run check`: passed.
- QA package validation: PASS; 15 actions, 19 use cases, zero uncovered actions.
- Contract: **18/18 passed**.
- Handler: **8/8 passed**.
- Deterministic simulation: **19/19 passed**.
- Focused Live recovery/checkpoint/scheduler/diagnostic and Studio UI tests: **92/92 passed**.
- No real-provider Live AI run, browser E2E, native Windows launcher test, Cloudflare import or deployment was performed for this patch.

## Compatibility and safety

- Factory version: **1.12.45**.
- Worker runtime: **1.16.0**, unchanged.
- Copilot action manifest: 15 actions, unchanged.
- No Cloudflare Worker, account, secret, connection or remote resource was changed.
- Invalid-response retries are bounded and consume the same explicit request cap; quota, authentication, safety-block and scenario assertion failures are not blindly retried.
