# Falco Factory — Live QA Reliability Update

## Scope

This update changes the local Falco Factory QA harness only. It does **not** modify, deploy, or reconfigure the production `falco-studio-copilot` Worker.

## Implemented

1. **Provider canary before the 18-case benchmark**
   - After the existing interactive production confirmations and `/health` protocol check, the CLI sends one side-effect-free `/chat` request.
   - The canary must return a non-empty reply and must not propose an action.
   - If it fails, the benchmark aborts before running any use-case scenarios and writes a `preflight_failed` report.
   - The canary consumes one unit of the same hard request budget.

2. **Rate-aware scheduling**
   - Production live requests are started at least 8.5 seconds apart.
   - The CLI waits one full interval after the canary before starting the suite.
   - A complete 18-case run is expected to consume 45 chat HTTP requests: one canary plus 44 canonical workflow requests. The existing 60-request production cap remains unchanged.
   - Avoid using the same Worker from the same public IP while the benchmark runs.

3. **Rate-limit classification and fail-fast circuit breaker**
   - Worker rate limiting (`HTTP 429`, `rate_limited`) is distinguished from Gemini provider rate limiting (`provider_rate_limited`, usually Worker `HTTP 503` with `providerStatus: 429`).
   - `Retry-After`, provider status, request ID, source and retryability are retained in safe diagnostics.
   - An explicit rate-limit response opens the live QA circuit immediately. Two consecutive provider/network infrastructure failures also open it.
   - Remaining scenarios are marked skipped without additional requests. No automatic retries are introduced.

4. **Action traces for reasoning failures**
   - Each live scenario emits a structured trace to TAP output and the JSON report.
   - Traces include action IDs, redacted parameter summaries, confirmation decisions, simulated result statuses, follow-up proposals and unexpected extra actions.
   - Account IDs, auth profile identifiers, credentials, tokens and secret-like values are redacted.
   - One-step safety limits remain strict. Unexpected second actions are not accepted or executed; the trace now identifies what the model proposed.

5. **Bilingual final-response assertions**
   - The canonical reply assertions accept English and Spanish wording for the same required concepts.
   - Exact action IDs, action ordering and parameter assertions remain strict.
   - The Create configuration prompt now explicitly asks Falco to recap the exact Worker name, business/project label, provider and model in its final response. The test still requires the exact requested business label and model.

## Validation performed in the working environment

`npm run falco:qa:core:v2` completed successfully:

- Root regression suite: 367 tests, 366 passed, 0 failed, 1 skipped.
- QA package validation: passed.
- Action contract suite: 18/18 passed.
- Handler suite: 6/6 passed.
- Workflow simulation suite: 18/18 passed.
- Additional tests cover canary authorization and behavior, CLI canary sequencing/budget accounting, request pacing, Worker-vs-provider 429 classification, circuit breaking, action trace retention and Spanish assertion samples.

The browser E2E suite was not rerun in this environment because Playwright/browser binaries were not installed. The previously tested Gemini selector fix (click the visible provider card, then assert the hidden radio state) is preserved in this package; the user had previously reported 8/8 browser E2E passing with that fix. No browser application code was changed.

No live Gemini calls were made during this validation. The CLI canary/production sequence was tested with mocked HTTP responses and a mocked child test process.

## Next command on the user's machine

After applying this repository update:

```powershell
npm run falco:qa:core:v2
```

Then, when ready to spend production requests:

```powershell
npm run falco:qa:live:v2
```

The CLI will request the exact Worker name and `PRODUCTION` confirmation, verify health/protocol v3, run the provider canary, wait 8.5 seconds, then start the paced 18-case benchmark. If the canary fails, no use-case scenario is run.

The resulting JSON report includes `providerCanary`, `minRequestIntervalMs`, total `chatRequestsUsed`, and `liveDiagnostics.actionTraces`.
