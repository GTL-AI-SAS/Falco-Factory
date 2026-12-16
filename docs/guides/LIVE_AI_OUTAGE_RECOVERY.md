# Live AI Qualification — provider outage recovery

## What happens during an outage

When the primary provider and configured fallback tiers fail with a recognized provider/infrastructure error, Live AI Qualification stops the current scenario safely. Factory 1.12.28+ can resume the remaining suite even if earlier scenarios ended in FAIL or INCONCLUSIVE; those completed outcomes are preserved and continue to block the final qualification gate.

This is different from a scenario `FAIL`:

- `FAIL` means the agent did not satisfy a behavioral or response assertion.
- `INTERRUPTED` means the suite could not finish because the provider or infrastructure stopped execution.
- `CANCELLED` means the operator explicitly cancelled the run.

An interrupted run never passes the production gate.

## Resume from Studio

1. Wait until the provider is healthy again.
2. Open the same local Falco project.
3. If the Factory candidate revision changed, reimport the same `TESTS.json` and rerun Technical Qualification.
4. Open Live AI Qualification. After an eligible interrupted run, the monitor also provides **Resume from checkpoint**.
5. Confirm the exact Worker name, check the restored pacing/evaluator settings and authorize the provider request cap.
6. Select resume.

The checkpoint restores previously completed `PASS`, `FAIL` and `INCONCLUSIVE` scenarios and skips them without rerunning. A scenario interrupted by an outage starts again from attempt 1 in a fresh conversation unless it had a valid provisional retry state, in which case it continues at attempt 2 or 3. No partial chat transcript or action result is replayed. Completed FAIL/INCONCLUSIVE outcomes are never converted into PASS.

## Why resume can be blocked

Studio now reports the specific mismatch. Resume is intentionally blocked if any of these changed:

- Worker identity.
- Candidate or Factory qualification revision (except the explicitly verified 1.12.25 → 1.12.26 bridge).
- `TESTS.json` suite hash.
- Primary or fallback provider/model configuration.
- Pacing or semantic evaluator settings.

This prevents mixing passing results from different test definitions or provider configurations.

The v1.12.25 compatibility bridge is narrow: it verifies the exact old candidate-hash algorithm, current local Worker source/configuration, and byte-identical scenario-semantic files. It does not allow arbitrary cross-version checkpoint reuse.

## Request budget and pacing

The provider HTTP attempt cap is cumulative across the resumed run. Increase it above the number already consumed. Saved pacing and evaluator settings are restored. Transient provider timeouts, upstream 5xx responses and transport failures receive at most two bounded retries (1.5s, then 4s) before the run is interrupted and checkpointed; there is no unbounded retry storm. The interrupted scenario is restarted only after the normal scenario cooldown. A 1.12.27 checkpoint is not migrated into 1.12.28 because the older writer did not retain terminal FAIL/INCONCLUSIVE outcomes; rerun Technical Qualification and start a fresh Live run after upgrading.

## Intelligence experiments

The **Compare Copilot intelligence** button opens the Test Lab experiment planner. It compares how many retrieved examples (0, 1, 3 or 5) affect Copilot response quality across a canonical baseline or held-out wording cases, with configurable repetitions and context budget. Planning does not call a provider. Real provider requests require explicit live authorization. All actions are simulated; the experiment does not deploy or write to Cloudflare.
