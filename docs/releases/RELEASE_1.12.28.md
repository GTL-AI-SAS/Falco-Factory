# Release AF — Falco Factory 1.12.28

**Live AI checkpoint recovery preserves completed PASS, FAIL and INCONCLUSIVE outcomes**

## What changed

### 1. Completed scenario failures no longer suppress recovery

A terminal scenario FAIL or INCONCLUSIVE remains a real completed outcome, but it no longer makes the remaining qualification suite non-resumable. Provider outages and operator cancellation can resume a matching run even when earlier scenarios failed or were inconclusive.

### 2. Checkpoints retain the complete bounded scenario outcome ledger

A resumable checkpoint now stores safe summaries for every completed scenario:

- PASS, FAIL or INCONCLUSIVE status.
- Scenario ID and repeat number.
- Attempt count and bounded attempt history.
- Evaluation method and bounded diagnostic category/stage/assertion identifiers where applicable. Per-attempt history stores only attempt number, status and evaluation method; raw per-attempt diagnostics are not retained.

It does not store prompts, completions, action traces or payloads, credentials, raw provider errors or private provider response bodies.

### 3. Resume restores outcomes and skips completed scenarios

When an operator explicitly resumes a matching checkpoint:

- Previously completed PASS, FAIL and INCONCLUSIVE scenarios are restored to the new run ledger and are not executed again.
- Existing FAIL and INCONCLUSIVE outcomes restore the final gate flags; they can never be silently converted to PASS.
- An interrupted scenario without a provisional retry state restarts from attempt 1 in a fresh conversation.
- An interrupted scenario with a valid provisional retry state resumes at attempt 2 or 3, without replaying completed attempts.
- Candidate, suite, provider, pacing and evaluator fingerprint checks remain mandatory.

### 4. Studio recovery guidance is explicit

The checkpoint dialog now reports completed PASS/FAIL/INCONCLUSIVE counts and explains that all completed outcomes are preserved. Cancellation guidance no longer implies that only PASS results survive.

## Safety boundaries

- A completed scenario FAIL remains FAIL; INCONCLUSIVE remains INCONCLUSIVE.
- Resume eligibility is separate from qualification readiness. Any preserved FAIL/INCONCLUSIVE continues to block the final Live AI gate.
- Provider timeouts/outages remain infrastructure interruptions, not scenario-quality retries.
- No provider request starts until the operator explicitly resumes.
- Every new request remains inside the existing request cap and scheduler pacing.
- No Copilot action contract, Worker runtime, Cloudflare account, deployment or remote resource is changed by this release.

## Upgrade note

The qualification fingerprint changes with Factory 1.12.28. Re-run the Technical Qualification gate and start a fresh Live AI run after upgrading. Do not migrate a 1.12.27 checkpoint: that runner could mark a run non-resumable after a terminal scenario failure and its checkpoint writer retained only PASS cases, so it cannot prove that earlier FAIL/INCONCLUSIVE outcomes would be preserved. The new recovery behavior applies to matching 1.12.28 checkpoints.

## Validation

See `IMPLEMENTATION_REPORT_1.12.28.md` for exact commands, test totals and limitations. This release's local tests do not constitute real Gemini/provider reliability validation or Windows-native launcher acceptance.
