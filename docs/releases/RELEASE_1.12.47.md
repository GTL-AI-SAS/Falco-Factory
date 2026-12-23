# Factory 1.12.47 / Release AY — Live AI model-failure recovery

## Summary

Fixes a Live AI Qualification control-flow defect where a provider HTTP 200 followed by a model-generated response that violated Falco's action/response contract was classified as a provider outage. After the bounded response retry, the run was interrupted instead of recording a scenario-quality failure and continuing through the suite.

## Changes

- Classifies completed model-output failures (`provider_empty_response`, `provider_output_truncated`, `provider_blocked`, and `provider_invalid_response` with evidence of a completed generation) as `model`, not `provider`.
- Preserves the original `FalcoLiveError` source, request ID, HTTP/provider status and safe diagnostics through the scheduler. Unknown local exceptions remain `runtime` failures rather than being mislabeled as provider outages.
- Model-output failures still receive the existing single bounded whole-chat retry after Worker-side schema repair/fallback. If that retry also fails, the current scenario consumes the existing scenario-quality retry policy (up to three attempts); it does not interrupt the entire qualification run.
- True provider transport, authentication, availability, quota and scheduler failures retain checkpoint/resume behavior.
- Live QA events now retain closed-vocabulary provider failure reasons, safe action-schema validation issue codes, parameter names, schema-repair flags and bounded request-kind/token counts. They never retain invalid parameter values, prompts, model response bodies or credentials.
- Scenario failure/retry/interruption events include redacted action traces and provider-attempt details, making the exact failing workflow step inspectable.

## Validation

- Focused provider/recovery/diagnostics/ledger tests: **56/56 passed**.
- The v1.12.46 canonical repository-layout and live-recovery tests pass in a fresh extraction; obsolete files left in an existing checkout are not part of this release and must be removed/migrated rather than weakening layout assertions.
- Full regression and browser E2E validation are pending in this packaging pass.
- No real-provider Live AI run was executed in this environment.

## Compatibility and safety

- Factory version: **1.12.47**.
- Worker runtime: **1.16.0**, unchanged.
- No Copilot actions, test scenarios, assertions, Examples, secrets or deployed Worker configuration were changed.
- No Cloudflare Worker was deployed or modified.
