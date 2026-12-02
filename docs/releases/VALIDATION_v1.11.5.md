# Falco Factory v1.11.5 — Validation Report

**Date:** 2026-12-02
**Base:** User-supplied Falco Factory v1.11.4 18-use-case live QA ZIP

## Regression suite

Command: `npm test`

- Tests: 355
- Passed: 354
- Failed: 0
- Skipped: 1

The skipped test remains platform-specific launcher behavior.

## Action contract

Command: `npm run falco:check-actions`

PASS — 14 actions; fingerprint `033b40b41168d82ece6f857ea8d6677f721656c0cf2a1b783c581472d09740c8`.

## Copilot QA

- Package validation: PASS; existing discovery/product-review and three draft-use-case warnings remain intentional.
- Contract: 18/18 passed.
- Deterministic simulation: 18/18 passed.
- Production target validation: PASS; canonical endpoint and explicit policy match.
- Production gate unit tests: PASS; missing flag, missing phrase, wrong phrase, wrong suite, over-budget, protocol v2 and endpoint mismatch are rejected.

## Not performed

- No live model/provider requests.
- No Cloudflare API calls.
- No Worker deployment or mutation.
- No native Windows test run.

The release ZIP was built from the validated source using `scripts/package-release.mjs` and excludes local credentials/runtime state.
