# Implementation report — Falco Factory 1.12.28 / Release AF

## Summary

Fixed the Live AI Carry On / Resume lifecycle so an earlier completed scenario FAIL or INCONCLUSIVE no longer blocks recovery of the remaining suite. Checkpoints now retain safe completed outcomes, and resumed runs restore and skip them while preserving the final qualification gate.

## Root cause from the supplied Live AI report

The 7 December report recorded 10 of 32 completed scenarios: 9 PASS and 1 FAIL. `UC-STUDIO-NAVIGATE` failed twice because the model proposed `studio.navigate` again after its simulated action had already succeeded. The retry policy correctly stopped after the second FAIL.

The next scenario, `UC-STUDIO-CREATE-CONFIGURE`, encountered a primary provider timeout and a fallback HTTP 503. The terminal report then recorded an operator cancellation with `resumeEligible: false`. The report contains no Factory version, candidate hash, suite hash or checkpoint contents, so the report alone cannot cryptographically prove its originating build or the exact persisted checkpoint.

The supplied 1.12.27 source archive SHA-256 matched the handoff's stated 1.12.27 baseline. Source inspection confirmed two defects:

1. `classifyLiveInterruption()` required there to be no earlier scenario failure before cancellation/provider interruption could be resumable.
2. `saveCheckpoint()` retained only `status === 'PASS'` records. The resume path also treated the saved list as passing-only and did not restore previous failure/inconclusive gate flags.

The UI only exposed the resume checkbox when the inspected checkpoint was valid, so the runner's false eligibility and incomplete checkpoint prevented the operator from carrying on safely.

## Implementation

- Removed the prior-scenario-failure veto from provider/cancellation interruption classification.
- Added bounded, allowlisted completed-scenario checkpoint normalization for PASS/FAIL/INCONCLUSIVE, including attempt history and safe diagnostic metadata.
- Checkpoint validation now verifies completed outcomes and their retry history, counts each outcome, and continues to enforce Worker/candidate/suite/provider/schedule/evaluator compatibility.
- Resume restores completed keys and prior FAIL/INCONCLUSIVE gate flags, re-emits their outcome summaries into the resumed run ledger, and skips those scenarios.
- Intermediate checkpoints remain resumable while a suite has work remaining, even after a terminal scenario failure. The final completed failed/inconclusive run remains non-resumable.
- PASS/FAIL/INCONCLUSIVE wording in Studio now reflects what the checkpoint actually preserves.
- The scenario retry policy itself was not weakened or changed.

## Files changed

- `falco-qa/lib/live-recovery.mjs`
- `falco-qa/lib/live-checkpoint.mjs`
- `falco-qa/qualification-cli.mjs`
- `ui/app.js`
- `ui/index.html`
- `tests/qualification/live-recovery.test.mjs`, `tests/qualification/live-run-ledger.test.mjs`
- `tests/qualification/live-checkpoint.test.mjs`
- `lib/shared/args.mjs`, `package.json`, `package-lock.json`
- `tests/studio/cli.test.mjs`, `tests/studio/ui.test.mjs`, `tests/projects/project-refresh.test.mjs`
- `README.md`, `AGENTS.md`, `docs/REPOSITORY_STRUCTURE.md`, `docs/README.md`
- `docs/guides/LIVE_AI_FLAKY_SCENARIO_RETRIES.md`, `docs/guides/LIVE_AI_OUTAGE_RECOVERY.md`, `docs/guides/LIVE_AI_PACING_AND_CANCELLATION.md`
- `docs/releases/RELEASE_1.12.28.md`, `docs/releases/IMPLEMENTATION_REPORT_1.12.28.md`

## Validation

- Focused Live checkpoint/recovery/retry/ledger tests: **23/23 passed**.
- `node --check` on the modified runner, checkpoint/recovery modules, UI and test files: **passed**.
- `npm test`: **643 total; 642 passed; 0 failed; 1 skipped**. The one skipped test is the Windows-native launcher test, which is not run on this Linux host.
- The final `npm run check` wrapper attempt timed out during its nested test run at test 501, without reporting a test assertion failure. The full `npm test` command then completed independently with the totals above, and every remaining gate was rerun individually and passed: canonical 14-action manifest, Copilot package validation, contract **18/18**, handler **7/7**, simulation **18/18**, English Examples **90 validated**, and Spanish Examples **90 validated**.
- `npm run falco:qa:browser:v2`: **not validated**; all **10/10** browser tests were skipped because Playwright is not installed in this host project.
- `npm ci` could not complete in this environment: npm registry DNS requests returned `EAI_AGAIN` and the install timed out. No dependency versions were changed; `package-lock.json` remains pinned. This is why Playwright was unavailable for browser E2E.
- `npm run release`: **passed**. Produced `GTL_AI_Falco_Factory_v1.12.28.zip` with 637 entries. `unzip -t` reported no errors; package and lockfile both declare 1.12.28. The archive check found no environment files, local project state, active QA run reports, `.wrangler`, or `node_modules`; historical sanitized reports already maintained under the repository archive remain included. SHA-256 is provided with the delivered archive.

## Not performed

- No real Gemini/provider inference or live-provider reliability test.
- No Cloudflare API write, Worker deployment, update or deletion.
- No Windows-native launcher acceptance. The current validation host is Linux.
- Browser E2E did not execute; 10 tests were skipped because Playwright was unavailable.


## Upgrade and recovery limitation

Factory 1.12.28 changes the qualification fingerprint. A 1.12.27 checkpoint is not migrated: its checkpoint omitted terminal FAIL/INCONCLUSIVE outcomes and cannot safely establish the full completed ledger. After installing 1.12.28, run Technical Qualification and start a fresh Live AI run. Future 1.12.28 interruptions can resume under matching fingerprints.
