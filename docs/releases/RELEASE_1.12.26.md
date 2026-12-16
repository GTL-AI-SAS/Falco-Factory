# Release AD — Falco Factory 1.12.26

## Purpose

Improve Live AI Qualification recovery after transient provider outages and correct two Studio layout defects observed in the field.

## What changed

### 1. Explicit resumable provider interruptions

- Transient provider failures (`provider_timeout`, `provider_upstream_unavailable`, `provider_unavailable`, exhausted quota retry, exhausted request budget and provider authentication failure) are recorded as `INTERRUPTED` when no prior scenario assertion failure makes the run ineligible for resume.
- The run is no longer presented as a scenario-quality `FAILED` result when the provider/infrastructure stopped execution before the suite completed.
- Completed passing scenarios are preserved. The interrupted scenario is restarted from its beginning on resume; partial conversation state and simulated action results are never replayed.
- The monitor offers **Resume from checkpoint** after an eligible interruption or operator cancellation.
- Resume continues to require an exact Worker, candidate, TESTS.json suite and provider configuration match. Saved pacing and evaluator settings are restored.
- Checkpoint compatibility diagnostics now identify which identity component changed instead of returning one generic mismatch message.
- Checkpoint schema v2 separates provider-configuration and pacing/evaluator fingerprints.
- A narrowly scoped v1.12.25-to-v1.12.26 compatibility bridge is included. It permits a legacy v1.12.25 checkpoint only when the generated Worker source/configuration reproduces the old candidate hash, the suite and provider settings match, and all pinned scenario-semantic files remain byte-identical. It is not a general cross-version bypass.
- A resumed run migrates the checkpoint to schema v2 and the current Factory fingerprint.

### 2. Test Lab launch card

- The card now groups its actions in a dedicated responsive flex container rather than placing four children in a three-column grid.
- The button is renamed **Compare Copilot intelligence**.
- The card and experiment dialog explain that the experiment compares 0/1/3/5 retrieved examples, uses the saved local Worker runtime, simulates actions, and only performs real provider calls after explicit live authorization.

### 3. Semantic evaluator layout

- Qualification dialog text inputs no longer apply `width: 100%` to checkboxes.
- The evaluator toggle has an explicit full-width label container, fixed checkbox sizing and normal wrapping at narrow widths.

## Safety boundaries

- No automatic provider retry loop was added for a broad provider outage. Falco stops safely and asks the operator to resume when the provider is available, avoiding repeated calls during an outage.
- Resume reuses only verified `PASS` scenarios. The interrupted scenario is rerun from its beginning in a fresh conversation.
- A reasoning/response-quality failure, changed Worker candidate, changed suite or changed provider configuration still blocks resume.
- `INTERRUPTED` never satisfies the Live AI production gate.
- Live actions remain simulated. No Cloudflare deployment or remote write is part of this recovery flow.

## Validation

- `npm test`: 630 tests, 629 passed, 0 failed, 1 skipped.
- `npm run check`: passed.
- Focused checkpoint, legacy compatibility, recovery classification, qualification gate and Studio UI tests passed.
- Legacy v1.12.25 checkpoint hash reconstruction was compared against the actual v1.12.25 source implementation using a synthetic local project; hashes matched exactly.
- No real Gemini inference or Cloudflare writes were performed.

## Upgrade note

The Factory qualification fingerprint changes with this release. Reimport the same `TESTS.json` for the new candidate and rerun Technical Qualification. If the interrupted v1.12.25 checkpoint is otherwise unchanged, Studio can recognize it through the pinned compatibility bridge and offer resume. If Worker source, suite or provider configuration changed, Studio explains the mismatch and requires a fresh run.
