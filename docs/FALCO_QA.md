# Falco QA — per-Worker specifications and gated testing

Falco Factory maintains a source-controlled QA package for each integrated Falco. QA artifacts live beside the host application under `falco-qa/`; they are not deployed to Cloudflare or stored in Worker Instructions/Knowledge.

## Active Copilot targets

| Worker | Role | QA package | State |
|---|---|---|---|
| `falco-studio-copilot` | Active recreated Worker | `falco-qa/falco-studio-copilot-v2/` | Worker name was reused after the previous deployment was deleted; health/protocol still requires verification |

The v2 package contains 14 actions, 18 canonical use cases (15 approved, 3 draft), 18 deterministic fixtures, 56 discovery records, 30 capability gaps, and a draft product specification. The 56 discovery records are carried forward from the v1 source-backed baseline; the v2 account-context and Create-form deltas are documented separately. Discovery/product approval remains pending.

## Responsibilities

| Artifact | Responsibility |
|---|---|
| Actions manifest | Defines what the model may propose. |
| Instructions and Knowledge | Describe model behavior and product context. |
| `falco-spec.json` | Identifies the Worker, protocol version, endpoint and action-manifest fingerprint. |
| `use-cases.json` | Defines user goals, preconditions, inputs, ordered workflows, branches, assertions and safety invariants. |
| `action-coverage.json` | Maps actions to approved/draft use cases or documented exclusions. |
| Fixtures | Provide deterministic proposals and synthetic action results. |
| Tests | Verify contracts, local handlers, workflow simulations, browser behavior and optional live model behavior. |
| QA CLI | Executes a selected suite only when a developer explicitly requests it. |

## Testing layers

| Layer | Model calls | What it validates |
|---|---:|---|
| Contract | 0 | Action definitions, parameters, results, use cases, fixtures and fingerprints |
| Handler | 0 | Real local Studio action handlers with stubbed host APIs |
| Simulation | 0 | Multi-step workflow sequencing and exact synthetic result assertions |
| Browser E2E | 0 | Real Studio UI/widget and local handlers with mocked chat/Cloudflare APIs |
| Live reasoning | Yes | Deployed Worker + real model decisions, using synthetic action results only |
| Operational E2E | Potentially | Real isolated resources and Cloudflare operations only with a separate explicit authorization design |

The current browser/handler tests do not execute real Cloudflare mutations. A future operational suite must use isolated resources and remain separate from live reasoning.

## Package structure

```text
falco-qa/
├── cli.mjs
├── lib/
├── schemas/
├── registry.json
└── falco-studio-copilot-v2/
    ├── falco-spec.json
    ├── actions-manifest.json
    ├── use-cases.json
    ├── action-coverage.json
    ├── discovery/
    ├── product-spec.json
    ├── fixtures/
    ├── tests/
    │   ├── contract/
    │   ├── handler/
    │   ├── simulation/
    │   ├── browser/
    │   └── live/
    └── reports/
```

The registry maps the actual Worker name `falco-studio-copilot` to the v2 QA-package directory. The `v2` suffix is a package revision label, not a Worker name. The previous QA package is archived under `falco-qa/archive/` and is not registered. The active root `copilot/ACTIONS_MANIFEST.json` belongs to the recreated Worker.

## Use-case lifecycle

The Integration Kit derives draft capabilities from the action manifest and inspects Instructions, Knowledge, handlers, host API contracts and user requirements. The manifest alone cannot define business requirements.

Generated cases begin as `draft`. The integration agent must turn atomic capabilities into actual user goals, combine actions into multi-step workflows where appropriate, define branches and failure behavior, and create executable tests. A case becomes `approved` only after review, with no open questions and test coverage for every declared level. Every approved workflow step needs a specific observable `expectedResult`, and its fixture must include one `expectedResults` assertion per step. Deterministic simulations compare returned status/data with those assertions; a generic 'handler succeeded' placeholder is not approvable.

Action coverage has four states: `covered`, `draft`, `excluded`, and `uncovered`. Manifest fingerprints detect action changes. `falco qa sync` creates/updates action-derived draft candidates and fixtures while preserving approved cases and custom test files. It does not silently repair incompatible approved workflows.

## Deterministic commands for v2

```bash
npm test
npm run falco:check-actions
node falco-qa/cli.mjs validate --worker falco-studio-copilot
node falco-qa/cli.mjs contract --worker falco-studio-copilot
node falco-qa/cli.mjs handler --worker falco-studio-copilot
node falco-qa/cli.mjs simulate --worker falco-studio-copilot
node falco-qa/cli.mjs browser --worker falco-studio-copilot
```

Convenience scripts are available as `falco:qa:validate:v2`, `falco:qa:contract:v2`, `falco:qa:handler:v2`, `falco:qa:simulate:v2`, and `falco:qa:browser:v2`.

Run all green deterministic layers without the browser dependency with:

```bash
npm run falco:qa:core:v2
```

Run all non-live layers, including browser E2E, with:

```bash
npm run falco:qa:full
```

Browser prerequisites:

```bash
npm ci
npx playwright install chromium
```

If Playwright or Chromium is unavailable, browser tests are marked skipped. An entirely skipped browser suite is not counted as a successful full QA run.

## Live evaluation gate

Live tests never run during application startup, chat, `npm test`, builds, integration, or deployment. They must use `callFalcoChat` or `callFalcoWorkflow` from `falco-qa/lib/live-client.mjs`; the CLI rejects direct `fetch` calls in live test files. `callFalcoWorkflow` simulates action results and never invokes host handlers or mutates Cloudflare.

New QA packages accept staging/isolated targets by default. Production is disabled by default. The active Copilot QA package deliberately opts into one narrow production target. The CLI additionally requires:

- `--confirm-live`;
- `--allow-production`;
- an interactive terminal;
- typing the exact Worker name;
- typing `PRODUCTION`;
- a `use-cases` suite and a maximum budget of 60 chat HTTP requests;
- a successful `/health` preflight with `status: "ok"`, `service: "falco"`, and `actionProtocolVersion: 3`.

Run the 18 canonical production reasoning evaluations:

```bash
npm run falco:qa:live:v2
```

The 18 cases are expected to use 44 chat HTTP requests. The shared file-backed ledger enforces the configured maximum across Node test processes. No automatic retries are performed. Reports record exact chat HTTP requests; they do not estimate internal model/provider calls or tokens. Provider/Cloudflare credentials are removed from the live test process environment.

Supplemental live tests cover clarification, unsupported operations, unknown-result interpretation and smoke behavior. They are not part of the production 18-case command and require a separately configured staging/isolated target. No staging/isolated target is currently configured.

## Sequential action protocol v3

The recreated `falco-studio-copilot` Worker must advertise `actionProtocolVersion: 3` from `/health`. With protocol v3, a successful action result may lead to one next action proposal. The widget and client validate each proposal against the exported manifest and require a separate confirmation for each action that needs one. Error, cancellation and unknown results stop the workflow. The client rejects repeated identical actions, preserves the original user goal and compact action-result history, and caps a workflow at five steps.

Protocol v2 remains available for older deployed Workers. Existing Workers are not upgraded automatically; runtime updates and frontend-kit re-exports must use the normal guarded deployment process.
