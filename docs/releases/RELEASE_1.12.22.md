# Release Z — Falco Factory 1.12.22

**Live AI pacing, separate request accounting and cancellation-safe qualification**

## Operator defaults

- **60 seconds between completed scenarios**
- **3 seconds between conversational turns inside a scenario**
- **1 second before each fallback-provider attempt**
- **Adaptive quota handling enabled**
- **Up to 3 safe rate-limit retries**, but only when the provider supplies an explicit `Retry-After` value

All waits are visible in the Live AI Operations monitor.

## What changed

### Pacing is now at the correct boundaries

The old 60-second scheduler wait occurred inside the Worker runtime's bounded provider-attempt timeout. A conversational turn could therefore time out while waiting for its provider request slot.

Release Z removes long waits from the provider HTTP scheduler:

- Scenario cooldowns run between completed scenarios.
- Turn delays run between Worker chat requests within the same scenario.
- Fallback delay is a short, abortable wait immediately before the fallback provider call.
- Explicit quota cooldowns are waited outside the Worker chat/provider timeout boundary.

### Separate request accounting

Live AI Qualification now distinguishes:

- **Conversation turns:** logical conversational steps in the scenario.
- **Worker chat requests:** local Worker `/chat` executions, including a safe Retry-After retry.
- **Provider HTTP attempts:** actual outbound primary and fallback HTTP attempts; this is what the request cap limits.
- **Fallback HTTP attempts:** the subset of provider HTTP attempts sent to fallback tiers.
- Provider responses, failures and rate-limit responses.

Synthetic forced failures do not consume the real provider HTTP attempt cap.

The Studio dialog now calls the cap **Maximum provider HTTP attempts**. The API accepts `maxProviderRequests`; the legacy `maxChatRequests` input remains accepted for compatibility.

### Adaptive quota handling

- The scheduler records provider-specific cooldowns from explicit `Retry-After` metadata.
- Short-window/unknown quota responses can be retried at the outer Worker-chat boundary, after the provider's stated wait, up to the configured retry count.
- Daily, monthly and exhausted quotas stop automatic retries.
- If no usable `Retry-After` is supplied, the runner does not invent an exponential delay or blindly retry.
- Fallback tiers whose provider is still in cooldown are skipped without making an HTTP request or consuming the cap.
- Saved cooldowns are included in the resume checkpoint and observed before the next Worker chat request.

### Cancellation and interruption

- Scheduler queue waits are abortable.
- Active provider fetches receive the run's abort signal.
- Fallback delay is abortable before the HTTP request is counted.
- Run interruption closes the scheduler and aborts active work.
- Queued attempts are rejected before reaching `fetch`.
- No new provider HTTP attempt may start after `run_interrupted`.

### Operations UI

The Live AI panel now shows the scenario, turn and fallback pacing plan; separate Worker-chat and provider-HTTP counters; fallback attempts; rate-limit responses; and distinct scenario, turn and quota wait phases.

## Compatibility and safety

- No canonical Worker runtime template was changed.
- Runtime version remains **1.14.0**.
- The 14-action Copilot contract and existing deployment behavior are unchanged.
- No Cloudflare deployment, remote Worker mutation or live provider inference was performed while building this release.
- `Falco Studio.exe` is carried forward from Release Y; its Windows-native launcher behavior must be checked on the target Windows installation.

## Validation

- `npm test`: **595 passed, 0 failed, 1 skipped** (596 total).
- `npm run check`: **PASS**; includes the same 596-test suite plus Copilot contract/example checks.
- Focused qualification, scheduler, fallback-adapter, checkpoint, diagnostics, Studio runner and UI tests: **82 passed, 0 failed**.
- JavaScript syntax checks: **PASS** for all modified source and test files.
- ZIP integrity: verified during packaging.
- Playwright browser E2E was not rerun in this environment; the skipped test remains an explicit acceptance item.
