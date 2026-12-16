# Live AI Qualification — pacing, accounting and cancellation

Release Z (Factory 1.12.22) replaces the old global provider-request interval with three separate pacing boundaries.

## Default schedule

| Boundary | Default | What it applies to |
|---|---:|---|
| Between completed scenarios | 5 seconds | After a scenario is recorded PASS/FAIL and before the next scenario starts |
| Between conversational turns | 1 second | Between Worker `/chat` requests within one scenario |
| Before fallback provider | 1 second | Immediately before each fallback provider HTTP request |

Scenario and turn waits occur outside the Worker provider-attempt timeout. The local Live qualification harness uses a 30-second primary timeout, 15 seconds per fallback attempt and a 90-second total provider-chain deadline. Fallback pacing occurs before the fallback timeout starts. Deployed Workers retain their production timeout profile.

## Request accounting

The request cap is now an **actual provider HTTP attempt cap**.

| Counter | Meaning |
|---|---|
| Conversation turns | Logical conversational steps in the test scenario |
| Worker chat requests | Local Worker `/chat` calls, including a Retry-After retry |
| Provider HTTP attempts | Actual outbound primary and fallback HTTP requests |
| Fallback HTTP attempts | Actual outbound HTTP requests to fallback tiers |
| Provider responses | HTTP responses received from providers |
| Provider failures | Failed responses or transport failures |
| Rate-limit responses | Provider HTTP 429 responses |

Synthetic forced failures used to test fallback logic do not consume the provider HTTP attempt cap because they do not contact a provider.

The Studio API accepts `maxProviderRequests`. `maxChatRequests` remains a legacy alias for existing integrations.

## Adaptive quota behavior

When a provider returns HTTP 429:

1. The runtime's existing fallback policy is allowed to handle the response.
2. The local scheduler records the provider, quota classification and explicit `Retry-After` cooldown.
3. If the final Worker chat response remains rate-limited and the quota is temporary (`short_window` or `unknown`), the runner may retry the whole Worker chat request only after the explicit Retry-After period, up to the configured retry count.
4. Daily, monthly and exhausted quotas stop automatic retries.
5. If the provider does not supply a usable Retry-After value, the runner does not guess a quota backoff. Transient network, provider-timeout and upstream-unavailable errors have a separate fixed two-retry policy.
6. Saved provider cooldowns are carried into the resume checkpoint and observed before the next Worker chat request. A fallback tier for a provider still in cooldown is skipped locally; it does not make an HTTP request or consume the request cap.

The scheduler does not sleep between provider HTTP requests. This is deliberate: provider pacing is applied before the bounded attempt begins, never inside the provider HTTP timeout. The deployed Worker retains its 12-second primary / 5-second fallback profile; local Live qualification uses the more tolerant profile above.

## Pause and cancellation

- Pause takes effect at the next safe conversational/scenario boundary or during an outer pacing wait.
- Cancel aborts the run signal, active provider fetch and queued scheduler acquisitions.
- On interruption, the runner closes the scheduler before recording `run_interrupted`.
- The scheduler rejects later queued attempts; it does not invoke their `send()` callback.
- The 1.12.28+ interrupted checkpoint preserves completed PASS, FAIL and INCONCLUSIVE outcome summaries, bounded attempt history and safe request metadata. Completed outcomes are restored and skipped on an explicit matching resume.

## Reading the Live AI monitor

- **Scenarios completed** — scenario results recorded.
- **Provider HTTP attempts** — actual outbound model requests and the authorized cap.
- **Provider activity** — primary/fallback provider, model, attempt duration and result.
- **Pacing plan** — scenario / turn / fallback delay values.
- **Pacing wait** — cumulative and current outer wait time.
- **Structured diagnostic events** — scenario/turn lifecycle, fallback delay, quota cooldown and interruption events.

No prompt text, model response content, API key or raw upstream error body is included in the structured diagnostic stream.

## Recommended first acceptance run

Use the defaults and a conservative provider HTTP attempt cap. Transient provider timeouts, upstream 5xx responses and transport failures receive up to two bounded retries (1.5s, then 4s); every retry consumes the request cap. HTTP 429 remains governed separately by explicit Retry-After. Observe one scenario end-to-end before allowing the full suite to continue. Confirm that:

- the first request starts immediately;
- subsequent turns wait about 1 second;
- the next scenario waits about 5 seconds after the previous scenario completes;
- a fallback attempt waits about 1 second before contacting its provider;
- provider HTTP attempts and Worker chat requests are different counters;
- cancellation produces `run_interrupted` and no later `provider_attempt_started` event.
