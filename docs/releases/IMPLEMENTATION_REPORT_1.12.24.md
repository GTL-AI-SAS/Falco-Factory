# Implementation report — Release AB (1.12.24)

## Baseline and problem

Factory v1.12.23. The supplied 32-scenario report generated 602 events, but only 250 were retained. Scenario outcomes and counters were reconstructed from that rolling view. Three visible failure traces contained correct Spanish cancellation and no-side-effects statements rejected by the old response evaluator. The navigation-only scenario proposed an extra read-only connections-list action. No evidence established all missing historical outcomes.

## Implementation

`falco-qa/lib/live-run-ledger.mjs` holds the independent scenario ledger, journal and cumulative counters. Studio keeps the recent 250-event display, persists snapshots after scenarios and persists the final full sanitized report, then releases the full journal from memory. The report endpoint retrieves the archive on demand. A 20,000-event safety ceiling is explicit; it never evicts scenario outcomes. Counters merge observed events with cumulative runner progress; token counts cover observed telemetry in the current execution, not previous resumed runs. Separate stdout/stderr UTF-8 decoders avoid interleaving partial lines. Known credentials are redacted before retaining diagnostic events.

`falco-qa/lib/live-selection.mjs` validates exact scenario IDs and 1–5 repetitions. Selected diagnostic runs use the same local runtime, request accounting and explicit live authorization, hold the project lock, check candidate identity, and do not call the production gate recorder or change the full checkpoint. Dedicated fallback probes are not run in this mode. Full qualification remains unchanged.

`live-assertions.mjs` accepts the recorded Spanish compound verb forms (e.g. "no se ha desplegado") while retaining action IDs, parameters, status and cancellation checks. This is a conservative wording matcher, not a general semantic judge; unseen paraphrases can still require review. The Spanish Instructions and English/Spanish Examples now explicitly stop after successful navigation-only requests. The navigation assertion has not been relaxed.

The scenario checklist now opens sanitized traces for pass/fail results, preserves repeat identity, and offers a rerun-failed selection. Completed-with-failures is distinct from interruption. The report includes both the full journal (up to its explicit safety limit) and the ledger. Intermediate snapshots preserve completed scenarios if Studio exits; events since the most recent snapshot may be lost on abrupt termination. Files live under `.falco-operations/qualification-runs/<folder>/` and remain private local evidence. No new automatic cleanup/expiry policy is introduced.

A refresh-after-update regression intermittently returned HTTP 409 because polling exposed terminal status before the active operation guard was released. The polling endpoint now exposes `working` until the guard is released, without weakening the guard itself.

## Acceptance boundaries

- No actual provider requests or Cloudflare writes during implementation.
- No changes to the canonical runtime templates or 14-action contract.
- No Windows-native launcher rebuild; verify on the target machine.
- No Playwright browser E2E run in this build environment. The browser suite and real Gemini qualification remain required.
- Previous reports with dropped events cannot be made complete by this release. If the original qualification sidecar still holds the full case list, it may recover historical outcomes.

## Final validation

- Full `npm run check` completed: 614 Node regression tests — 613 passed, 0 failed, 1 skipped (Windows-only).
- Copilot contract 18/18; handlers 7/7; simulations 18/18.
- Both Examples libraries validated: 90 examples each, covering 18 use cases.
- New tests exercise 602-event rollover, exact cancellation reply fixtures, independent scenario ledger, journal ceiling, repeat identity and diagnostic-only qualification boundaries. Studio API regression also exercises retention after rollover and full report retrieval.
- The intermediate refresh-after-update 409 was reproduced on a full run, passed in isolation, then addressed by deferring externally visible terminal status until the active-job guard is released. The final full regression passed.
