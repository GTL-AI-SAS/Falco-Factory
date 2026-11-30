# Falco Factory v1.9.1

**Generic starter, API action workflows and model-catalog feedback**

## Model discovery feedback

Create, Manage and Test Lab now expose a visible model-fetch lifecycle: contacting the provider, compatible-model count, success/warning/error state and an enabled model dropdown when compatible models are available. Successful and failed lookups play the corresponding Studio sound cue when sounds are enabled. Status is announced through an accessible live region. A provider response with zero compatible models does not enable the dropdown.

## Generic starter project

The first-run sample is now **Example Workspace**. It is neutral across industries and contains reference knowledge, operational instructions and a structured API action manifest:

| Action | API method | Confirmation |
|---|---|---|
| `api.records.get` | GET | No; read-only |
| `api.tickets.create` | POST | Required |
| `api.tickets.update` | PATCH | Required |
| `api.records.archive` | DELETE-style archive | Required; archive only, no permanent deletion |

The model can propose only the declared action IDs and bounded parameters. The host website must register fixed handlers that call its own trusted API client. The model cannot choose URLs, HTTP methods, headers, credentials or executable code. The integration example is `frontend-kit-template/integration/api-actions.example.js`.

## Test Lab

The fictional session-local API now supports GET, POST, PATCH and DELETE-style archive calls. The Inspector shows method, fixed endpoint, payload, status, response, duration and idempotency information. Writes require the shared confirmation flow and are idempotent. All records are synthetic and isolated to the disposable Test Lab session; no external business API is contacted.

## Knowledge starters and cleanup

Replaces vertical-specific presets with Customer support, Project operations and Knowledge assistant templates. Removes the legacy vertical-specific starter controls, action presets, integration examples, CLI sample references and tests. Existing deployed Workers and their secrets are not changed by installing the Factory update.

## Validation

- `npm test`: 256 passed, 0 failed, 1 skipped (after the new generic-example route test: 257 tests total; see final validation record in `docs/TEST_LAB.md`).
- Browser E2E scripts are included for Studio, Test Lab and the API action widget. They require Playwright and a browser executable. In restricted environments, Chromium may reject loopback navigation with `ERR_BLOCKED_BY_ADMINISTRATOR`; run them on the target Windows machine or a CI runner with loopback access.
- No Cloudflare Worker is deployed or modified by this release patch.
