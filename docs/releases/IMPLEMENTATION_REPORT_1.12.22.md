# Implementation report — Falco Factory 1.12.22 / Release Z

## Scope

Implement the requested Live AI Qualification settings and architecture:

```json
{
  "scenarioDelaySeconds": 60,
  "turnDelaySeconds": 3,
  "fallbackDelaySeconds": 1,
  "adaptiveQuotaHandling": true
}
```

Also provide cancellation fixes, separate request accounting, and tests proving that no provider request starts after run interruption.

## Files changed

### Qualification scheduler and execution

- `falco-qa/lib/live-scheduler.mjs`
  - Removed global inter-request pacing from the provider HTTP scheduler.
  - Retained serial, one-in-flight request gating and the explicit provider HTTP attempt cap.
  - Added abortable FIFO acquisition, close/drain semantics, per-provider Retry-After cooldown tracking and request accounting.
  - Added `waitForLiveDelay()` for pause/cancel-aware waits outside provider timeouts.
  - Added normalized scenario/turn/fallback schedule options.
  - Provider diagnostics/checkpoint callbacks are non-blocking and cannot extend the Worker provider timeout.

- `falco-qa/qualification-cli.mjs`
  - Applies 60-second scenario waits between completed scenarios.
  - Applies 3-second turn waits between conversational turns in the same scenario.
  - Applies explicit Retry-After waits outside the Worker chat request boundary.
  - Separates conversation turns, Worker chat requests and provider HTTP attempts.
  - Persists schedule settings, request counters and provider cooldowns in the checkpoint.
  - Uses the schedule settings in the checkpoint configuration fingerprint so a run cannot resume under changed pacing/quota settings.
  - Closes and aborts the scheduler before emitting `run_interrupted`.

- `falco-qa/lib/experiment.mjs`
  - Adds a short abortable delay before fallback provider requests.
  - Passes the bounded provider attempt signal into the outbound fetch and scheduler.
  - Keeps synthetic forced failures outside real provider HTTP request accounting.

- `falco-qa/lib/live-diagnostics.mjs`
  - Adds safe event types for scenario, turn, fallback and quota waits; conversation turn lifecycle; Worker chat requests; and provider-attempt cancellation.
  - Adds bounded metadata for the distinct request counters and pacing configuration.

- `falco-qa/lib/live-checkpoint.mjs`
  - Includes the selected pacing and adaptive quota settings in the checkpoint configuration fingerprint.

### Studio and runner

- `falco-qa/lib/studio-test-runner.mjs`
  - Passes the new schedule options to the qualification CLI.
  - Changes the authorized cap to provider HTTP attempts.
  - Retains `maxChatRequests` as a compatibility alias.
  - Computes a bounded run timeout that includes scenario, turn, fallback and explicit Retry-After wait budgets.

- `lib/studio/ui-server.mjs`
  - Accepts the new options.
  - Sanitizes and exposes the new progress counters.
  - Summarizes Worker chat requests, conversation turns, fallback HTTP attempts and rate-limit responses separately.

- `ui/index.html`, `ui/app.js`
  - Replaces the old global provider interval control with scenario, turn and fallback delay controls.
  - Adds adaptive quota handling.
  - Clarifies the request cap as actual provider HTTP attempts.
  - Shows pacing phases and separate request counters in the Live AI monitor.

### Tests

- `tests/qualification/live-scheduler.test.mjs`
  - Tests no global wait inside provider attempts.
  - Tests serial request gating, provider cooldown recording, cap enforcement, cancellation and close semantics.
  - Explicitly asserts that after `run_interrupted`, no queued provider HTTP attempt starts.
  - Tests pause/resume and cancellation during pacing waits.

- `tests/qualification/fallback-adapter.test.mjs`
  - Confirms primary/fallback requests use the serial scheduler without timeout-consuming global pacing.

- `tests/qualification/studio-test-runner.test.mjs`
  - Validates new defaults, custom schedule settings, new provider cap name and legacy alias.

- `tests/studio/ui.test.mjs`
  - Validates the updated dialog, settings and live-run controls.

## Safety and compatibility

No files under `templates/worker/` were changed. The runtime manifest version remains 1.14.0. No production Worker, Cloudflare account, credential store or live provider endpoint was touched.

## Validation results

| Validation | Result |
|---|---:|
| Full `npm test` | 595 pass / 0 fail / 1 skipped |
| `npm run check` | PASS |
| Focused Live qualification and Studio tests | 82 pass / 0 fail |
| Modified JavaScript syntax checks | PASS |
| ZIP integrity | PASS |
| Live provider inference | Not run |
| Cloudflare deployment | Not run |
| Playwright browser E2E | Not rerun |

## Known acceptance items

1. Install on Windows and verify the carried-forward `Falco Studio.exe` launches correctly.
2. Run one instrumented Live AI qualification with the 60s / 3s / 1s defaults.
3. Confirm the UI shows separate conversation/Worker-chat/provider-HTTP counts.
4. Trigger or observe a provider timeout and confirm no requests occur after `run_interrupted`.
5. Verify a real provider `Retry-After` is respected outside the provider timeout.
6. Verify daily/monthly/exhausted quota classification stops retries.
7. Run browser E2E on a machine with Playwright installed.
