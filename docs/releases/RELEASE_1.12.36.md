# Release AN — Falco Factory 1.12.36

**Focus:** Value-free diagnostics for failed exact action-parameter alternatives.

## Problem

The Live AI trace showed `paramsAnyOf` being evaluated with two alternatives, but only recorded `matched: false`. Because `authProfile` and `accountId` are intentionally redacted, the event could not distinguish a wrong profile identifier, wrong account identifier, missing field, extra field or type mismatch. The exact matcher itself uses strict deep equality; weakening it would undermine the purpose of explicitly enumerated alternatives.

## Changes

- Keep exact deep equality for legacy `params` and every `paramsAnyOf` alternative.
- On a failed comparison, record a bounded summary for each alternative: `missingFields`, `unexpectedFields`, `mismatchedFields` and `typeMismatches`.
- Record only validated parameter field names and mismatch categories. Never include expected values, actual values, account IDs, profile identifiers, credentials or request bodies in the mismatch summary.
- Carry the summary through Live AI action traces, diagnostic normalization and the persistent scenario ledger.
- Display the per-alternative mismatch in the Live AI scenario detail and event timeline.
- Add regression coverage for wrong `authProfile`, wrong `accountId`, type mismatch, exactness, canonical evaluation and diagnostic redaction.

## Compatibility and safety

- `paramsAnyOf` remains exact-object matching; no subset matching, aliases, coercion or silent omission is introduced.
- Action IDs, schemas, confirmation flags, result shapes, workflow order, statuses, mandatory reply checks and safety assertions are unchanged.
- The 15-action Copilot manifest, action protocol v3, Worker runtime, `TESTS.json`, Worker Instructions/Knowledge, Cloudflare connections and deployed Worker are unchanged.
- No Cloudflare request, deployment, credential change or remote mutation is part of this release.
- The qualification runner and tests are part of the candidate fingerprint. After upgrading, run a fresh Technical Qualification and start a fresh Live AI run; do not resume a checkpoint created against 1.12.35.

## Upgrade

Extract the complete Factory 1.12.36 ZIP into a new directory for a clean install, or review/overlay the source files into the existing Factory installation while preserving `.generated`, `.falco-connections.json`, `.falco-operations`, `.falco-test-lab`, `.wrangler`, `.env*`, local project data and credentials. No Copilot configuration re-import or Worker deployment is required because the action contract and `TESTS.json` are unchanged.

See `IMPLEMENTATION_REPORT_1.12.36.md` for the exact validation performed and remaining platform checks.
