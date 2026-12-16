# Falco Factory v1.12.18 — Release V

## Paced, retryable and resumable Live AI Qualification

Release V turns Live AI Qualification into a controlled long-running test runner. It addresses short-window provider rate limits without changing the model, weakening scenario assertions or changing the deployed Worker.

### Studio experience

- Keeps the credential dialog introduced in v1.12.17.
- Uses a 60-second default minimum interval between provider requests; operators can select 15, 30, 60, 120 seconds or a custom interval from 15 to 600 seconds.
- Serializes provider traffic so only one provider request is in flight at a time.
- Shows scenario progress, provider request count, current case, wait countdown and retry number.
- Provides Pause, Resume and Cancel controls for long-running qualification.
- Offers resume only when a matching interrupted checkpoint exists.

### Scheduler and provider behavior

- Applies pacing to every actual provider HTTP attempt, including primary calls, fallback attempts, fallback probes and retries.
- Counts every actual provider HTTP attempt, including retries, against the explicit hard request cap. Synthetic failures used to exercise fallback paths are local-only and consume neither provider quota nor pacing slots.
- Retries transient HTTP 429 provider rate limits up to the configured maximum (0–5 retries).
- Respects provider `Retry-After` values, including delta-seconds and HTTP-date formats. If no hint is present, uses bounded exponential backoff based on the configured request interval.
- Tracks provider-specific cooldowns so a fallback request does not erase the primary provider's cooldown. Synthetic primary/preceding-tier failures in fallback qualification are local simulations; only target fallback requests consume the real-provider budget.
- Stops retrying immediately when the provider classifies the quota as daily, monthly or exhausted. Waiting cannot restore an exhausted quota.
- Keeps opt-in rate-limit fallback behavior intact: when the saved Falco configuration allows fallback on 429, the original 429 is returned to the runtime's fallback policy instead of being retried by the scheduler.

### Safe resume and cancellation

- Writes an atomic local checkpoint after provider attempts and immediately after rate-limit responses.
- The checkpoint stores only Worker/candidate/suite/provider-configuration fingerprints, passing scenario summaries, request accounting, last-request timestamps and provider cooldown timestamps. It contains no credentials, prompts or raw provider response bodies.
- Resume requires exact Worker, artifact hash, suite hash and provider-configuration fingerprint matches. Only previously passing scenarios are reused; the interrupted scenario is rerun. Reasoning/response-quality failures make the checkpoint ineligible for resume.
- Pause is observed between provider attempts; cancel is observed during scheduler waits and in-flight requests. Completed passing scenarios remain available for a matching resume.
- A fully successful Live AI gate removes its checkpoint. An interrupted or infrastructure-failed run retains the checkpoint for a deliberate resume.

### Regression coverage

Added tests for:
- Default and custom request pacing.
- One-at-a-time serialization under concurrent callers.
- Global and per-provider spacing.
- Retry-After delta-seconds and HTTP-date handling.
- Exponential backoff and maximum retry behavior.
- Immediate stops for daily/monthly/exhausted quota classifications.
- Hard request-cap accounting, including retries.
- Provider cooldown persistence through fallback and interrupted-run checkpoint restoration.
- Pause/cancel behavior and the actual local primary-to-fallback provider path through the shared scheduler.
- Safe checkpoint validation and malformed pacing-state rejection.

### Validation performed

| Validation | Result |
|---|---:|
| `npm test` | 580 PASS · 0 FAIL · 1 SKIP |
| `npm run check` | PASS |
| Live scheduler + checkpoint tests | 14/14 PASS |
| Provider adapter tests | 9/9 PASS |
| Fallback adapter + scheduled local provider integration | 7/7 PASS |
| ZIP packaging / integrity | PASS · 580 entries · 3,907,951 bytes |

The single skipped test in `npm test` is the existing native-launcher test that is not applicable on the Linux build host. `npm run falco:qa:full` was also attempted, but its 10 Browser E2E cases were all skipped because the pinned Playwright dependency/browser is unavailable in this build environment. The QA CLI correctly refused to report the all-skipped browser suite as a successful full QA run. `npm ci` timed out while attempting dependency installation, so browser E2E remains pending a machine with the declared dependencies installed.

No real AI provider calls were made during implementation or validation. No Cloudflare calls, deployments, Worker mutations, account changes or remote secret operations were performed.

### Next step

Install v1.12.18 in a fresh sibling directory, preserve existing local state, run `npm ci`, then run **Manage → Quality & Observability → Production Qualification → Run Live AI Gate**. The default 60-second spacing is intentionally conservative. Review the request cap, credential dialog and exact Worker name before authorizing real provider calls. If the run is interrupted by quota/infrastructure conditions, Studio should offer a matching checkpoint for resume.
