# Release AE — Falco Factory 1.12.27

**Bounded flaky Live AI scenario retries and checkpoint-safe continuation**

## What changed

### 1. Fixed three-attempt confirmation policy

The Live AI runner now applies a bounded policy to completed scenario-quality failures:

1. A first-attempt PASS is accepted immediately.
2. A first-attempt FAIL schedules a fresh second attempt.
3. If attempt 2 FAILs, the scenario is finally marked FAIL and no third attempt is made.
4. If attempt 2 PASSes after the first failure, a third fresh confirmation attempt is required. The scenario passes only if attempt 3 also passes; an attempt-3 failure remains a final FAIL.

An INCONCLUSIVE semantic evaluation remains inconclusive and is not converted into a pass. Provider/infrastructure failures, cancellation and request-budget exhaustion do not enter the scenario retry policy; they use the separate interruption and checkpoint/resume lifecycle.

### 2. Independent attempts and accounting

- Every attempt starts a new isolated conversation and recreates the simulated action results from the same TESTS.json case.
- Exact action IDs, parameters, confirmation outcomes, simulated statuses and response assertions remain unchanged.
- Retry attempts consume the same explicit provider HTTP request cap and observe the configured scenario cooldown and provider cooldowns.
- TESTS.json `repeats` remain independent from retry attempts. Each repeat gets its own retry sequence.
- The UI distinguishes clean first-pass results from scenarios recovered after a flaky first attempt.

### 3. Retry-safe checkpoint and resume

- Checkpoints persist a minimal retry state when a scenario has a provisional FAIL or a second-attempt PASS awaiting third-attempt confirmation.
- If an outage or operator cancellation interrupts a retry sequence, resume continues at the exact pending attempt (attempt 2 or 3), without discarding the completed attempt history.
- Previously passing scenarios remain reusable under the existing exact Worker/candidate/suite/provider configuration fingerprint rules.
- Only final scenario failures make the run non-resumable for the existing reasoning/response-quality rule. Provisional retry failures do not prematurely block recovery.
- Retry checkpoint state contains only bounded status/diagnostic metadata; no prompts, raw completions, action payloads or credentials are stored.

### 4. Operator visibility

- Live events show the current scenario attempt, the next scheduled attempt and bounded attempt history.
- Final PASS results can be labelled `PASS · RETRIED` and the summary counts recovered flaky results separately.
- Final FAIL results retain the attempt count and diagnostic summary.

## Safety boundaries

- No provider-wide outage is blindly retried as a scenario-quality failure.
- A first PASS is not needlessly repeated.
- A second FAIL is terminal; there is no unbounded retry loop.
- A second PASS is not enough to erase the first failure; the third attempt must also pass.
- `INCONCLUSIVE` never satisfies the Live AI production gate.
- All actual primary, fallback and evaluator HTTP attempts remain subject to the existing cap and scheduler.
- No Worker runtime, action contract, Cloudflare account, deployment or remote resource is changed by this release.

## Upgrade note

The Factory qualification fingerprint changes with this release. Re-run the technical gate and start a fresh Live AI run under 1.12.27. An interrupted 1.12.26 checkpoint is not carried across this qualification-runner revision; retry state created by 1.12.27 is resumable within the matching 1.12.27 candidate, suite and provider configuration.

## Validation

See `IMPLEMENTATION_REPORT_1.12.27.md` for exact regression results. Real Gemini inference and Cloudflare writes are not part of local regression validation.
