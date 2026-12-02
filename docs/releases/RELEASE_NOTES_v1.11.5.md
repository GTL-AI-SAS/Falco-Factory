# Falco Factory v1.11.5 — Explicit production reasoning-evaluation opt-in

## Summary

Adds a deliberately narrow production authorization path for the `falco-studio-copilot` 18-use-case real-model reasoning benchmark.

## Changes

- Adds the `--allow-production` CLI flag.
- Adds a second interactive confirmation requiring the exact word `PRODUCTION`, in addition to typing the exact Worker name.
- Requires `--confirm-live`, an interactive terminal, the exact `production` target, a matching package opt-in, and the target endpoint to exactly equal `falco-spec.json.endpoint`.
- Restricts production runs to `--suite use-cases`, protocol v3 and a maximum of 60 chat HTTP requests.
- Registers the existing canonical Copilot endpoint as the explicit production target.
- Extends package validation and the JSON schema to recognize production only when the package explicitly opts in.
- Keeps generated QA packages staging/isolated-only by default.

## Side-effect boundary

The production benchmark uses the real deployed Worker and configured AI provider but supplies synthetic action results. It does not invoke Studio host handlers, Cloudflare APIs, deployments, deletions or Test Lab operations. Real model usage, Worker request logs and rate-limit counters may still be affected. The 18 scenarios are expected to use 44 chat HTTP requests; the runner enforces a hard maximum of 60 with no automatic retries.

## Protocol prerequisite

The deployed Worker must advertise `actionProtocolVersion: 3` from `/health`. The live workflow evaluator refuses protocol v2.

## Validation

- `npm test`: 354 passed, 0 failed, 1 skipped (355 total).
- `npm run falco:check-actions`: PASS (14 actions; unchanged fingerprint).
- Copilot QA validation: PASS with the existing human-review warnings.
- Copilot contract: 18/18 passed.
- Copilot deterministic simulation: 18/18 passed.
- No real-model evaluation was run during release validation.
- No Cloudflare API calls or Worker deployments were performed.
