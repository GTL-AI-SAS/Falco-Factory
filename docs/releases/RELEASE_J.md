# Release J — Falco Factory 1.12.6

**Worker runtime source:** 1.13.0 (unchanged) · **Action protocol:** v3 · **Baseline:** Release I / Factory 1.12.5

## Mission

Release J closes the Studio-side gaps found while exercising the Release I Copilot continuation and ordered-fallback features. It does not deploy or modify the remote `falco-studio-copilot` Worker.

## What changed

### Copilot continuation and workflow correctness

- The integrated Studio Copilot client timeout is now 60 seconds. The local proxy allows a maximum 58-second total request budget, with at most 28 seconds for each Worker request. This leaves time for the one bounded local proposal-repair request without racing the browser timeout.
- The proxy classifies local Worker-request timeouts separately from generic connection failures and returns safe retryable diagnostics, including whether the request was a continuation and which prior action result it carried.
- When a continuation fails after a successful Studio action, the response explicitly says that the action completed and will not be repeated. The existing client keeps the pending result and the retry control reuses it.
- Retrying a completion error no longer double-counts the completed step. The next proposal resumes at the correct workflow step and the five-step cap remains intact.
- Local contract-repair feedback is no longer truncated by the 2,000-character message cap. The proxy returns the original rejected action ID and validation codes, plus whether the repair succeeded and which action was repaired.
- The frontend client now retains sanitized local-proxy diagnostics, and the widget exposes repair results in its technical details.
- Completion summaries redact credential-shaped fields and account IDs before displaying action result data.

### Ordered fallback configuration

- Added a shared strict validator for ordered fallback entries and their exact `FALCO_FALLBACK_1_API_KEY` through `FALCO_FALLBACK_3_API_KEY` bindings. Normal model IDs such as `gpt-4.1-mini` and `claude-3-5-haiku` now validate correctly in the browser and backend.
- Fixed the browser validator's over-escaped regular expressions.
- Fixed `settingsProposal` so an explicitly supplied ordered chain is authoritative; changing the first provider/model no longer silently clears the chain.
- Connected the Manage UI's `fallbackChainKeys` to the settings backend and deployment pipeline. Each newly added or changed tier receives its own independent provider/model preflight.
- Existing tier credentials are preserved only when the previous configuration confirms they exist and the provider/model remain unchanged at that tier. New or changed tiers require their own credential when fallback is enabled.
- Switching from an ordered chain back to the legacy single fallback requires a separately entered and checked legacy credential; an ordered-chain presence flag is no longer mistaken for a legacy secret.
- Request-scoped tier keys are cleared after the operation and are not written into project config, Wrangler vars, exported source or job responses. The deployment helper receives only the temporary keys needed for the exact operation.

### Per-attempt diagnostics

- Lifecycle telemetry now records individual provider attempts (attempt ID, Worker request ID, provider/model, tier, fallback flag, status, retryability, duration and upstream status), separately from the aggregate attempt summary.
- Continuation transport failures and successful/failed proposal repairs receive dedicated lifecycle events with allowlisted schema issue codes.
- Telemetry continues to exclude secret values, provider keys, local Studio tokens and raw request bodies.

## Regression coverage added

- Full local-proxy/client/action-controller workflow test: successful verification, provider timeout, continuation-only retry, next-step inspection, identical action result/workflow ID and exactly one host execution per action.
- Local-proxy timeout classification test, including safe partial-result messaging.
- Invalid continuation proposal test proving one bounded repair, exact validation diagnostics and zero execution of the malformed proposal.
- Workflow-resume step accounting regression test.
- Ordered fallback validator, browser asset, independent tier preflight, unchanged-binding preservation, secret cleanup and missing-tier refusal tests.
- Per-attempt and proposal-repair telemetry allowlist/redaction tests.

## Safety boundaries

- No Cloudflare deployment, Worker load, Worker update, Worker deletion, secret write, KV write or live provider experiment was performed for Release J.
- The source runtime target remains 1.13.0; the Worker-side provider orchestrator was not changed in this release. A live Worker upgrade is neither implied nor authorized.
- Native Windows, browser E2E, live provider and live Cloudflare acceptance remain separate gates. See [VALIDATION_J.md](VALIDATION_J.md) and the [December 4 manual acceptance snapshot](../copilot/status/COPILOT_MANUAL_ACCEPTANCE_2026-12-04.md).
