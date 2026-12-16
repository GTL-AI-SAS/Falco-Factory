# Implementation report — Falco Factory 1.12.26

## Summary

Release AD addresses the provider-outage interruption and the two UI defects shown in the 2026-12-07 Studio screenshots.

## Recovery lifecycle

`falco-qa/lib/live-recovery.mjs` classifies provider/scheduler interruptions independently from scenario assertions. The qualification runner returns `INTERRUPTED` for eligible infrastructure interruptions and persists a checkpoint containing only previously passing cases, cumulative request accounting, pacing state, provider cooldown state, current scenario ID and evaluator settings.

The Studio process adapter recognizes a resumable terminal event and stores the run as `interrupted`, not `failed`. The Live AI monitor displays a recovery action. The operator can reopen the authorization dialog with resume preselected. The dialog restores saved pacing/evaluator settings and shows the exact checkpoint status.

On resume, previously passing scenarios are reused. The scenario interrupted by the outage is restarted from its beginning. No partial conversation or synthetic action result is resumed.

## Checkpoint compatibility

Checkpoint schema v2 stores separate `providerConfigHash` and `scheduleHash` values. Validation reports Worker, candidate/Factory revision, suite, provider configuration and pacing/evaluator mismatches independently.

A pinned compatibility manifest for Factory 1.12.25 supports the current outage-recovery upgrade without generally weakening candidate binding. The manifest contains the exact v1.12.25 Factory file hashes used by the old candidate-hash algorithm plus hashes for 55 scenario-semantic files. The compatibility helper:

1. Verifies the manifest's own SHA-256.
2. Verifies the scenario-semantic files remain byte-identical.
3. Recomputes the v1.12.25 candidate hash from the current local Worker source/configuration plus the pinned old Factory file hashes.
4. Offers the alias only for `falco-studio-copilot` and only when every check succeeds.
5. Still requires exact suite and provider/pacing configuration matches.

A manual reconstruction test compared the new helper's output against `candidateHash()` from the extracted v1.12.25 source. The hashes matched exactly. An automated test also verifies that an unchanged v1.12.25 checkpoint is inspectable and that changing generated Worker source changes the compatibility hash.

This bridge is deliberately specific to 1.12.25 → 1.12.26. Future releases must explicitly review or replace it; it is not intended to silently allow arbitrary cross-version resumes.

## UI fixes

### Test Lab / Intelligence experiments

The launch card previously placed four direct children in a three-column CSS grid. The final child could collapse to a very narrow implicit grid track, forcing its text into vertical wrapping. The actions are now grouped into `.lab-launch-actions`, with responsive flex and mobile stacking rules.

The action is now labelled **Compare Copilot intelligence**. Its card and dialog explain that it compares example retrieval arms (0/1/3/5 examples), canonical or held-out wording cases, repetitions and context budget. It uses the saved local Worker runtime and simulated actions; a plan does not call a provider, and real provider calls require explicit authorization.

### Semantic evaluator toggle

A broad `.qualification-live-dialog .field input { width:100% }` rule overrode the checkbox's intrinsic 16px width. The checkbox consumed the label's available width and squeezed the explanatory text into a vertical column. The selector now excludes checkboxes and radios; the evaluator toggle has explicit flex sizing and normal text wrapping.

## Files changed

- `falco-qa/lib/live-recovery.mjs` (new)
- `falco-qa/lib/live-checkpoint.mjs`
- `falco-qa/qualification-cli.mjs`
- `falco-qa/lib/live-diagnostics.mjs`
- `falco-qa/compatibility/factory-1.12.25-checkpoint-manifest.json` (new)
- `lib/projects/qualification-checkpoint-compat.mjs` (new)
- `lib/projects/qualification.mjs`
- `lib/studio/ui-server.mjs`
- `ui/app.js`
- `ui/index.html`
- `ui/styles.css`
- Version metadata and focused tests.

## Test results

- Full regression: 630 total, 629 passed, 0 failed, 1 skipped.
- `npm run check`: passed, including canonical action-manifest checks and English/Spanish example validation.
- Focused checkpoint/recovery/UI tests: passed.
- No provider inference, Cloudflare API writes or deployment was performed.

## Known limitations

- No automatic retry is attempted after a provider-wide outage. The operator chooses when to resume.
- Resume requires the same provider configuration and pacing/evaluator settings. A changed provider or suite is intentionally not merged into prior passing evidence.
- The compatibility bridge covers only the verified 1.12.25 → 1.12.26 transition.
- Browser E2E and Windows-native launcher acceptance remain separate validation steps.
