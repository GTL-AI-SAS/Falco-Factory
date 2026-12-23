# Live AI flaky scenario retries

Factory 1.12.27+ uses a fixed bounded retry policy for completed scenario-quality failures. Factory 1.12.28+ also allows a matching interrupted run to resume after earlier terminal FAIL/INCONCLUSIVE outcomes, preserving those outcomes exactly.

| Attempt sequence | Final outcome |
|---|---|
| PASS | PASS immediately; no retry |
| FAIL → FAIL | FAIL after attempt 2 |
| FAIL → PASS → PASS | PASS, marked as recovered from a flaky first attempt |
| FAIL → PASS → FAIL | FAIL after attempt 3 |
| Any INCONCLUSIVE evaluation | INCONCLUSIVE; no automatic scenario retry |

Each attempt is a new isolated conversation. The same TESTS.json prompt, expected actions, simulated results and assertions are applied each time. The attempt history is retained in the local run diagnostics.

## Separate from provider outage recovery

A provider timeout, HTTP outage, request-budget exhaustion, cancellation or scheduler failure is not treated as a scenario-quality FAIL. The run is interrupted and uses the separate checkpoint/resume flow. If an interruption occurs after a provisional FAIL or after attempt 2 has passed, the checkpoint preserves that retry state so resume continues with the pending attempt rather than restarting the retry sequence. Completed PASS, FAIL and INCONCLUSIVE scenarios are also retained in the checkpoint. On resume they are restored into the run ledger and skipped; a prior FAIL/INCONCLUSIVE does not suppress recovery of the remaining suite. The final qualification still fails/remains inconclusive when any preserved scenario has that outcome.

## Request budgets and repeats

Every provider HTTP request made by a retry consumes the existing explicit provider HTTP attempt cap. Retries observe configured scenario pacing and provider Retry-After cooldowns. `TESTS.json` `repeats` are independent: every repeat is a separate scenario execution with its own retry sequence.

This policy reduces sensitivity to one-off model variance. It does not weaken deterministic action checks, response assertions, safety requirements or the independent semantic evaluator. A final FAIL or INCONCLUSIVE still blocks the Live AI qualification gate.

## Rerunning failed scenarios

After a full run finishes with failures, **Rerun failed scenarios** offers two modes:

- **Diagnostic only** (default): runs the selected scenarios 1–5 times. The gate does not change.
- **Counted** (untick Diagnostic only): each scenario runs until it fails once or passes three times in a row, without the retry policy above. Three passes replace its failed result. The gate passes when no failed scenario is left. If a fallback is configured, it is checked at the end; without that proof the last repairs are not saved.

A counted rerun accepts only scenarios that failed in the current full run. Any change to the candidate makes the evidence stale.
