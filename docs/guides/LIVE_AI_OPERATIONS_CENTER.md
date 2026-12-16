# Live AI Qualification — Operations Center

Release Y (Factory 1.12.21) adds a structured operator view to **Manage → Qualification → Live AI Qualification**.

## What the run actually does

The Factory's Live AI Qualification is a local, isolated execution of the verified Worker runtime source. It makes real HTTP requests to the configured AI provider(s), but simulates Copilot/Studio action results locally. It does not call Cloudflare APIs, deploy or update a Worker, change secrets, or execute host actions.

This is distinct from the separate `falco-qa` production/staging live suite that calls a deployed Worker endpoint.

## Event sources

The Operations Center combines three sources into one bounded event stream:

1. **Existing Worker custom logs** — `falco_provider_failure`, `falco_chat`, `falco_internal_failure`, `falco_configuration_failure` and `falco_knowledge_unavailable` are captured from the isolated runtime's console output and normalized into the qualification event schema.
2. **Provider transport observations** — the local allowlisted fetch adapter records request start outcomes, HTTP status, elapsed time, timeout/network failures, and bounded 429 metadata. It never records request headers, authorization values, request bodies, response bodies, prompts or completions.
3. **Scheduler and scenario events** — request-slot waits, attempt reservations, provider cooldown/retry decisions, scenario starts/results, fallback probes and run lifecycle events.

These events reuse the Worker event vocabulary where possible, but they are **local qualification diagnostics**, not Cloudflare Observability queries. They do not appear in the deployed Worker's Cloudflare log stream. Use Manage → Observability for deployed traffic.

## Studio interface

While a Live AI run is active, the Operations Center shows:

- Current phase and a plain-language explanation of what is happening.
- Completed, passed and failed scenario counts.
- Provider HTTP attempt count versus the authorized request cap.
- Provider response and transport failure counts, plus input/output token totals when the existing telemetry event provides them.
- Elapsed time, accumulated scheduler wait and the next request-slot countdown.
- Configured minimum request interval, observed minimum gap and any detected interval violations.
- A scenario checklist with queued/running/pass/fail state.
- A provider timeline showing primary/fallback tier, provider, model, attempt duration, HTTP status, quota classification, Retry-After, request ID and sanitized attempt summaries.
- A structured event log that can be downloaded as a sanitized JSON report.
- Collapsed raw runner output for deeper process-level investigation.

The event feed is capped at 250 events per run. Older events are counted and dropped from the in-memory/UI timeline; the run's retained diagnostic report is stored under `.falco-operations/qualification-runs/<worker>/<run-id>.json` using the existing private atomic JSON writer.

## Data and privacy boundary

The diagnostic schema is an allowlist. It stores only bounded identifiers and operational metadata: provider/model names, request and attempt IDs, scenario IDs, timestamps, durations, HTTP status, known error codes, quota classifications, retry hints, fallback outcome, scheduler metrics and token counts.

It does not store prompts, model responses, action parameters/results, API keys, authorization headers, raw provider error payloads, or arbitrary exception messages. The existing Worker telemetry's optional conversation-debug fields are not copied into the qualification event stream.

## Reading common outcomes

| Observation | Interpretation |
|---|---|
| `provider_transport_failed` + `provider_timeout`, with no HTTP status | The local request was aborted/timed out before a usable HTTP response was received. This is not evidence of a 429 or exhausted quota. |
| `provider_response_received` + HTTP 429 | The provider returned a rate-limit response. Inspect `quotaType` and `retryAfterSeconds`. |
| `provider_rate_limited` | The scheduler recognized the 429 and applied the saved retry/fallback policy. |
| `provider_chat_failed` | The Worker runtime's existing structured failure log, including per-tier attempts and request ID. |
| Primary timeout followed by fallback timeout | Both attempts failed. If both tiers use the same provider, this is model fallback rather than independent provider redundancy. |
| Event attempt count differs from scheduler call count | Investigate the event stream and pacing metrics; the UI explicitly reports this discrepancy rather than silently reconciling it. |
| `intervalViolations` is nonzero | At least one observed provider request start was closer than the configured global minimum interval (with a 5 ms measurement tolerance). Treat this as a scheduler defect until explained. |

A provider timeout does not establish that the provider is down globally. It establishes only that this attempt did not finish within the runtime's configured deadline.

## Safe sharing

Use **Download sanitized report** to export the bounded event stream and run metadata. Inspect it before sharing externally. The separate raw runner output is still subject to the existing `sanitizeTestOutput` credential redaction and should also be reviewed before sharing.
