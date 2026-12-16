# Release Y — Falco Factory 1.12.21

**Live AI Qualification Operations Center**

## Delivered

- Captures the existing safe Worker custom log events (`falco_provider_failure`, `falco_chat` and selected runtime failures) during local Live AI Qualification.
- Adds provider transport events with provider/model/tier, elapsed time, HTTP status, timeout/network classification and bounded 429 metadata.
- Adds scheduler/scenario lifecycle events and exposes actual provider attempt metadata.
- Adds observed minimum request gap, interval-violation count, accumulated/current wait time and event-vs-scheduler request-count comparison.
- Stores up to 250 normalized events per run and exposes a sanitized JSON download.
- Replaces the minimal Live AI status display with an operator-focused panel: current activity, scenario checklist, provider timeline, pacing, token metadata and structured diagnostics.
- Keeps raw runner output available in a collapsed details section.

## Safety

- No Cloudflare API calls, deployments, Worker mutations or remote secret operations are added.
- No additional provider requests are introduced by diagnostics. The existing qualification requests are observed in-process.
- Prompts, completions, action payloads, API keys, authorization headers and raw provider error bodies are not captured.
- Existing request cap, global/per-provider pacing, retry/backoff, pause/resume/cancel and hash-bound checkpoint behavior remain in place.
- The UI labels these as local qualification events, not Cloudflare Observability records.

## Qualification boundary

This release improves diagnosis and operator visibility; it does not make an unavailable provider available and does not change the provider's 12-second primary / 5-second fallback runtime attempt deadlines. A failed Live AI run remains a failed gate. No production-ready status is inferred from technical tests or diagnostic improvements.

## Validation

See `IMPLEMENTATION_REPORT_1.12.21.md` for exact focused/full test results, packaging and environment limitations.

## Validation snapshot

- Automated regression: 596 passed, 0 failed, 1 skipped.
- `npm run check`: PASS, including Copilot contract 18/18, handler 7/7, simulation 18/18 and both 90-example libraries.
- Browser E2E: 10 skipped because Playwright is unavailable in the build environment; rerun after installing pinned dependencies/browser.
- No real provider inference or Cloudflare operations were performed during build validation.

Package: 602 archive entries. ZIP integrity check passed. A SHA-256 checksum sidecar accompanies the ZIP.
