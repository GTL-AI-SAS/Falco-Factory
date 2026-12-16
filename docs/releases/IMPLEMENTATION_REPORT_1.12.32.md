# Implementation report — Falco Factory 1.12.32 / Release AJ

## Scope

Improve local Live AI Qualification reliability, fix resume UI behavior, preserve interrupted 1.12.31 checkpoints and add regression coverage. No real provider, remote Worker, Cloudflare account or production resource was accessed.

## Code changes

- `templates/worker/src/providers/orchestrator.mjs`: adds a bounded local-QA-only timeout profile; deployed Workers retain 27s total / 12s primary / 5s fallback defaults. Fallback pacing is performed before the per-provider timeout starts.
- `templates/worker/src/providers/shared.mjs`: raises the maximum accepted per-request timeout to 60 seconds while preserving the default 12-second timeout.
- `falco-qa/lib/experiment.mjs`: passes the local-only timeout profile to the isolated Worker and captures safe network transport codes.
- `falco-qa/qualification-cli.mjs`: uses 30s primary / 15s fallback / 90s total, a 95s local Worker watchdog, 30s evaluator requests, two bounded retries for transient provider failures, and retry timeline events. Recovered failures are retained in the event history but cleared as the terminal provider failure after a successful retry.
- `falco-qa/lib/live-recovery.mjs`: centralizes transient provider retry eligibility and backoff.
- `falco-qa/lib/live-diagnostics.mjs` and `ui/app.js`: expose sanitized transport codes and retry events in the Live provider timeline.
- `falco-qa/lib/live-scheduler.mjs`, `falco-qa/lib/studio-test-runner.mjs`, `lib/studio/ui-server.mjs`, `ui/app.js`, `ui/index.html`: use 5-second scenario and 1-second turn defaults; extend the outer local test watchdog to cover the longer provider chain.
- `ui/app.js`: permits resume when a secure DPAPI credential profile is absent, requests credential re-entry, and explains why completed runs have no resumable work.
- `lib/projects/qualification-checkpoint-compat.mjs` and `falco-qa/compatibility/`: add a pinned 1.12.31 checkpoint compatibility manifest and keep the 1.12.25 bridge compatible across reliability-only timeout/pacing changes.

## Focused validation

Command:

```sh
node --test tests/projects/qualification-checkpoint-compat.test.mjs tests/providers/fallback.test.mjs tests/qualification/live-recovery.test.mjs tests/qualification/live-diagnostics.test.mjs tests/qualification/live-scheduler.test.mjs tests/qualification/studio-test-runner.test.mjs tests/studio/ui.test.mjs
```

Result: **112 passed, 0 failed, 0 skipped**.

The tests include production-default timeout preservation, local 30s/15s/90s timeout override, fallback pacing outside provider timeout, two bounded transient retry decisions, safe transport-code diagnostics, 1.12.31 checkpoint compatibility, credential-vault-independent resume UI and completed-run explanation.

## Full validation

Command: `npm run check`

Result: **PASS**.

- Core Node suite: 656 tests, 655 passed, 0 failed, 1 skipped. The skip is the native Windows DPAPI round-trip, which is platform-gated and cannot execute in this Linux build environment.
- Copilot action contract checks: PASS.
- Copilot validate: 18/18 PASS.
- Copilot contract: 7/7 PASS.
- Copilot handler: 18/18 PASS.
- Copilot simulation: 18/18 PASS.
- English Examples: 90 examples / 18 use cases validated.
- Spanish Examples: 90 examples / 18 use cases validated.

Browser E2E was not run because Playwright is not installed in this environment; no package installation or network-dependent setup was attempted. Actual Windows DPAPI and real-provider Live AI runs remain to be performed on the target Windows machine. No real-provider benchmark, remote Worker deployment, Cloudflare account mutation or production promotion was performed.

## Release artifact

Packaging is performed by `npm run release`. Final archive: `dist/GTL_AI_Falco_Factory_v1.12.32.zip` (approximately 4.6 MB). ZIP integrity is verified with `unzip -t`; the SHA-256 sidecar is `dist/GTL_AI_Falco_Factory_v1.12.32.zip.sha256`.

