# Implementation report — Falco Factory 1.12.34 / Release AL

## Scope

Implemented explicit, validated alternative assertions across the Studio Live AI qualification runner and the canonical per-Worker QA package. The goal is to accept multiple deliberately authored, behaviorally equivalent action parameter objects or response forms without allowing arbitrary parameter drift or bypassing mandatory safety checks.

## Implementation

- `paramsAnyOf` is supported by qualification-suite normalization, canonical QA package validation, deterministic simulation and live reasoning evaluation.
- Each parameter alternative is validated against the registered action contract. Exactly one of `params` or `paramsAnyOf` is required. Alternatives are unique, bounded to 2–8 and matched with exact deep equality.
- Scenario-level `anyOf` supports additive reply assertion groups. `replyIncludes` and local-phrase `replyCriteria` are supported in imported Live AI TESTS; canonical `liveEvaluation.anyOf` supports `replyMustMatch` and `replyMustNotMatch` regex groups.
- Existing mandatory action sequence, action ID, exact result status, confirmation behavior, reply assertions and safety checks remain outside OR semantics.
- Sanitized traces report matched alternative index/count without parameter values. New failure code `any_of_assertion_unmatched` is accepted by diagnostics and checkpoint validation.
- Updated remote Worker-load verification to accept `{accountId}` or `{authProfile, accountId}` exactly.
- Added `paramsAnyOf` to the canonical use-case workflow for the same action and kept the deterministic fixture on the first valid alternative.
- Candidate hashing now covers the QA validator, manifest generator, simulation engine, live use-case evaluator, schema, canonical use cases and simulation fixtures changed here.

## Test evidence

| Validation | Result |
|---|---:|
| Targeted alternative-assertion and diagnostics tests | 47 passed / 0 failed / 0 skipped |
| QA package validation | PASS |
| Contract suite | 18 passed / 0 failed / 0 skipped |
| Deterministic simulation | 19 passed / 0 failed / 0 skipped |
| JS syntax checks | PASS |
| JSON/schema parsing | PASS |

## Not yet verified

- Windows Technical Qualification in the user's environment.
- Full Playwright browser suite on Windows.
- New Live AI run against the actual deployed Copilot.

Full `npm run check` completed successfully. Root `npm test`: 674 tests, 673 passed, 0 failed, 1 Windows-only launcher test skipped on Linux. Qualification suite: 90/90 passed. QA contract/handler/simulation: 45/45 passed.

No remote Worker or Cloudflare resource was modified. No live model/provider request was made.
