# Implementation report — Falco Factory 1.12.36 / Release AN

## Scope

Add value-free field-level diagnostics to failed exact action-parameter comparisons, preserve them through the Live AI diagnostics pipeline, and make them visible in Studio. No action contract or Worker configuration changes.

## Files changed

- `falco-qa/lib/live-assertions.mjs` — computes per-alternative missing, unexpected, mismatched and type-mismatched field names only.
- `falco-qa/qualification-cli.mjs` — attaches the mismatch summary to the failed action trace before the scenario is recorded.
- `falco-qa/lib/evaluate-use-case.mjs` — carries the same safe summary in canonical QA evaluation traces.
- `falco-qa/lib/live-diagnostics.mjs` — strictly allowlists and bounds mismatch fields while discarding all unrecognized data.
- `ui/app.js` — shows the exact alternative-level field differences in the Live AI scenario detail and event timeline.
- `tests/qualification/` and `tests/studio/ui.test.mjs` — regressions for exact matching, mismatched fields, type mismatches, evaluator trace propagation, UI presentation and diagnostic redaction.
- `docs/qa/ALTERNATIVE_ASSERTIONS.md`, its mirrored configuration guide and QA READMEs — document the diagnostic shape and privacy boundary.
- Release metadata/docs and version constants — bump Factory to 1.12.36 / Release AN.

## Privacy properties

The mismatch summary stores field names and boolean structure only. It does not store expected or actual parameter values. Existing trace sanitization continues to redact `accountId`, `authProfile`, credentials and secret-like values. The diagnostic normalizer reconstructs the allowed summary from a strict field allowlist, so arbitrary raw values are dropped.

## Validation performed

All commands ran under Node.js v22.16.0 on Linux.

- Final `npm run check`: **PASS**.
  - Root Node test suite: **676 passed, 0 failed, 1 skipped** (the platform-specific Windows native-launcher test is not executable on Linux).
  - Copilot action-manifest synchronization: **PASS**, 15 actions, unchanged fingerprint.
  - QA package validation: **PASS**; the existing draft-use-case review warnings remain unchanged.
  - Contract suite: **18/18 passed, 0 skipped**.
  - Handler suite: **8/8 passed, 0 skipped**.
  - Deterministic simulation: **19/19 passed, 0 skipped**.
  - English and Spanish Examples checks: **95 examples each, PASS**.
- JavaScript syntax checks for all modified runtime/UI modules: **PASS**.
- `npm run release -- /mnt/data/falco-paramsanyof-release`: **PASS**. The full 1.12.36 ZIP passed `unzip -t`, contains 617 entries including `Falco Studio.exe` and `main.cmd`, and contains no private local-state directories, dependency caches or environment files.
- A 25-file Release AN overlay patch ZIP was also created and passed archive-integrity validation.

## Environment limitation

`npm ci` could not complete because the environment could not resolve `registry.npmjs.org` (`EAI_AGAIN`) and timed out. Therefore the Playwright browser E2E suite and Windows-native launcher validation were not run. The single root-suite skip is the expected Windows-only test on Linux; no tests were removed or weakened.

## Operational boundary

No live provider call, Cloudflare API call, Worker deployment, connection change or remote mutation was performed. Because qualification source and regression tests are included in the candidate fingerprint, install 1.12.36 and run a fresh Technical Qualification plus a fresh Live AI Qualification. `TESTS.json` and the 15-action manifest are unchanged; no configuration re-import or Worker redeployment is required.
