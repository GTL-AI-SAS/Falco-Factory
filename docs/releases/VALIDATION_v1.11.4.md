# Falco Factory v1.11.4 — Validation Report

**Date:** 2026-12-02  
**Source:** User-supplied `Falco-Factory-current(3).zip`  
**Fix:** Windows-safe filesystem path resolution in `tests/qa.test.mjs`

## Regression suite

Command:

```bash
npm test
```

Result in the available Linux validation environment:

- Tests: 353
- Passed: 352
- Failed: 0
- Skipped: 1

The skipped test is platform-specific launcher behavior. The original Windows report had 352 passing tests and one failure in the product-spec CLI test. The failing test now derives its path using `fileURLToPath(import.meta.url)`, the Node.js-supported conversion for filesystem paths.

**Windows execution note:** The patch addresses the Windows URL-path conversion shown in the supplied PowerShell stack trace. A native Windows rerun was not available in this validation environment; please rerun `npm test` on the same Windows machine after installing this release to confirm there.

## Action contract

Command:

```bash
npm run falco:check-actions
```

Result: PASS — 14 actions; canonical action fingerprint unchanged.

## Copilot QA package

Command:

```bash
node falco-qa/cli.mjs validate --worker falco-studio-copilot
```

Result: PASS. Existing product-review warnings remain intentional:

- Discovery catalog remains pending human review.
- Product specification remains `draft_for_product_review`.
- Three action use cases remain drafts.

## Product specification command

Command:

```bash
node falco-qa/cli.mjs product --worker falco-studio-copilot
```

Result: PASS — 56 scope recommendations, 10 top journeys, 12 initiatives; human approval remains pending. The command is read-only.

## Deterministic Copilot suites

- Contract: 18/18 passed.
- Simulation: 18/18 passed.
- No model/provider calls were made.

## Release hygiene

The release was built using `scripts/package-release.mjs`, which excludes local connection metadata, Test Lab sessions, operation state, `.env`/`.dev.vars` files, generated projects and test logs.

## Not performed

- Native Windows execution of the full suite.
- Playwright browser E2E.
- Live model evaluations.
- Cloudflare API calls or Worker deployments.

No deployed Worker or Cloudflare resource was modified.
