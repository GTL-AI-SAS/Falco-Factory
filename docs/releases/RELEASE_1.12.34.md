# Release AL — Falco Factory 1.12.34

**Focus:** Explicit OR semantics for qualification assertions without weakening deterministic safety gates.

## Changes

- Adds exact `paramsAnyOf` alternatives to imported Live AI qualification steps and canonical QA use-case workflow steps.
- Adds additive scenario-level `anyOf` response assertion groups. Assertions inside each branch are ANDed; branches are ORed.
- Adds canonical live-evaluation `anyOf` regex groups for portable QA use cases.
- Keeps legacy `params` exact-match behavior and all existing action-ID, sequence, confirmation, result-status, mandatory reply, and safety assertions.
- Validates every parameter alternative against the registered action manifest; rejects duplicate alternatives, invalid parameters, unsupported fields and malformed OR branches.
- Adds selected-alternative diagnostics without persisting parameter values.
- Extends qualification checkpoint diagnostic allowlists for `any_of_assertion_unmatched`.
- Updates `UC-REMOTE-WORKER-LOAD-FLOW` to accept either the minimal account-only verification or the same account plus the selected `authProfile`.
- Adds coverage for OR matching, exactness, safety invariants, configuration normalization, diagnostics and canonical QA simulation.
- Expands the candidate fingerprint to include all qualification engine modules and canonical QA input files changed by this release.

## Compatibility and safety

- Existing qualification suites using `params` and existing reply assertions continue to work unchanged.
- `paramsAnyOf` is exact equality against one explicitly listed object; it is not subset matching and does not permit arbitrary extra parameters.
- Scenario `anyOf` is additive. Existing mandatory checks still run, and safety assertions cannot be moved into OR branches.
- The 15-action Copilot manifest, action protocol v3, Worker runtime, UI Intelligence navigation action, Cloudflare configuration and deployed Worker are unchanged.
- No Cloudflare calls, deployments, credential changes or live provider calls are part of this release.

## Validation performed

- Targeted alternative-assertion and diagnostics tests: 47 passed, 0 failed, 0 skipped.
- QA package validation: PASS (15 actions, 19 use cases, 19 fixtures; existing draft/review warnings remain).
- Contract suite: 18/18 passed, 0 failed, 0 skipped.
- Deterministic simulation suite: 19/19 passed, 0 failed, 0 skipped.
- JavaScript syntax checks and JSON/schema parsing: PASS.

Full `npm run check` completed successfully. Root `npm test`: 674 tests, 673 passed, 0 failed, 1 Windows-only launcher test skipped on Linux. Qualification suite: 90/90 passed. QA contract/handler/simulation: 45/45 passed. The Windows Technical Qualification, Playwright browser suite and Live AI provider run remain to be verified on the Windows installation before production qualification.

## Upgrade

Overlay the complete Factory 1.12.34 archive onto the existing Factory directory as usual, preserving private local state. Import the updated `falco_configuration/TESTS.json` into the existing `falco-studio-copilot` project. The action manifest and Worker configuration do not change. The updated qualification suite changes its suite hash; start a fresh Live AI run rather than resuming a checkpoint created against the old suite.
