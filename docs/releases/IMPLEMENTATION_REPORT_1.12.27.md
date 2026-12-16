# Implementation report — Falco Factory 1.12.27 / Release AE

## Summary

Implemented the fixed bounded retry policy for flaky Live AI scenarios, surfaced attempt outcomes in the Studio Operations UI, and extended the existing hash-bound checkpoint so provider interruptions during a retry sequence resume at the exact pending attempt.

## Retry policy

- A first-attempt PASS is accepted immediately.
- A first-attempt FAIL is provisional and schedules attempt 2.
- A second-attempt FAIL is terminal; no third attempt is made.
- A second-attempt PASS after a first FAIL schedules attempt 3 as a confirmation. Attempt 3 must PASS for the scenario to pass; otherwise the final result is FAIL.
- INCONCLUSIVE is not retried and cannot pass the gate.
- Provider, scheduler, request-budget, cancellation and infrastructure failures are handled by interruption/checkpoint recovery, not scenario-quality retries.

Every attempt creates a new `runSimulatedWorkflow` execution and resets the action-step cursor, so each attempt is a fresh conversation using the same test prompt and synthetic action results. Existing action, parameter, confirmation and response assertions are unchanged. `TESTS.json` repeats remain independent of per-scenario retry attempts.

## Retry-aware recovery

`live-checkpoint.mjs` now accepts a bounded retry-state record with only:
- scenario ID and repeat;
- next attempt number;
- completed attempt numbers and PASS/FAIL statuses;
- bounded diagnostic category/stage, error code and assertion identifiers.

Valid resumable prefixes are only `FAIL → next attempt 2` and `FAIL → PASS → next attempt 3`. Checkpoint validation binds the retry state to `currentCase`, the same Worker/candidate/suite/provider/pacing/evaluator fingerprints, and the existing passing-case ledger. Raw prompts, completions, action payloads and credentials are not stored. On resume, the runner continues at attempt 2 or 3 without repeating earlier attempts.

## UI and telemetry

- Live progress shows the current scenario attempt and next scheduled attempt.
- The activity timeline records `scenario_retry_scheduled` and retry cooldown events.
- Final results retain a bounded attempt history.
- Recovered scenarios display `PASS · RETRIED` and increment `scenariosRecovered` separately from clean first-pass successes.
- The Live AI authorization dialog explains the fixed retry policy and distinguishes it from provider outage recovery.

## Files changed

- `falco-qa/lib/live-retry-policy.mjs` (new policy and checkpoint-state validation)
- `falco-qa/qualification-cli.mjs` (attempt execution, retry scheduling, attempt telemetry and checkpoint continuation)
- `falco-qa/lib/live-checkpoint.mjs` (retry-state persistence and validation)
- `falco-qa/lib/live-diagnostics.mjs` (retry events and bounded attempt history)
- `falco-qa/lib/live-run-ledger.mjs` (recovered-flaky scenario summary)
- `lib/projects/qualification.mjs` (include retry policy in candidate fingerprint)
- `lib/studio/ui-server.mjs`, `ui/app.js`, `ui/index.html` (progress, timeline, result detail and operator guidance)
- `frontend-kit-template/QUALIFICATION_TESTS_GUIDE.md` (document retry semantics for TESTS.json authors)
- `tests/qualification/live-retry-policy.test.mjs` (new policy tests)
- `tests/qualification/live-checkpoint.test.mjs`
- `tests/qualification/live-diagnostics.test.mjs`
- `tests/qualification/live-run-ledger.test.mjs`
- `tests/studio/ui.test.mjs`
- Version metadata and Release AE documentation.

## Validation

- `npm test`: **639 tests; 638 passed, 0 failed, 1 skipped**.
- Post-suite QA gates: canonical 14-action manifest check, Copilot package validation, contract (18/18), handler (7/7), simulation (18/18), and both 90-example libraries all passed.
- Focused retry/checkpoint/diagnostic/ledger/UI tests passed.
- Browser E2E and Windows-native launcher acceptance were not run as part of this change.
- No real Gemini inference, Cloudflare API writes, Worker deployment or remote mutation was performed.

## Known operational behavior

Retries consume the same explicit provider HTTP attempt cap and respect scenario pacing and provider cooldowns. A suite with many flaky cases may therefore reach the cap sooner and interrupt safely; operators can raise the cap within the existing maximum when authorizing the run. This is intentional: retries must not bypass the operator's request budget.

The Factory qualification fingerprint changes with 1.12.27. A 1.12.26 checkpoint is not reused across this runner revision; run the technical gate and start a fresh Live AI run after upgrading. New 1.12.27 retry checkpoints are resumable when the candidate, suite and provider/schedule fingerprints still match.
