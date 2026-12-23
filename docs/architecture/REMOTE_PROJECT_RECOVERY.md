# Remote Falco project rehydration

**Introduced:** Factory 1.12.2  
**Entry point:** Manage → Workers → Load Worker  
**Backend:** `lib/cloudflare/worker-lifecycle.mjs` + `lib/projects/project-refresh.mjs`

## Purpose

A local `.generated/<worker>` directory is a working copy, not the sole source of truth for a deployed Factory-managed Falco. If the local directory is missing, `Load Worker` can create a new editable local project from the deployed Worker's verifiable configuration and content.

This is **project rehydration**, not byte-for-byte recovery of arbitrary source code. The runtime is regenerated from the official Worker template shipped with the current Factory release. Custom runtime edits made outside Factory and secret values cannot be reconstructed.

## Load behavior

1. Validate the exact `falco-*` Worker and Cloudflare account against a complete account-scoped inventory.
2. Reuse a matching local project if one already exists.
3. Search only the bounded, known legacy Factory locations and import a matching original local source if found.
4. If no local source exists, call `recoverRemoteProject` with the exact Worker/account/connection.
5. Read the active deployment fingerprint, Worker settings/bindings, script modules and supported content. Do not execute downloaded JavaScript.
6. Validate the Worker identity, a single 100%-active version, recognizable runtime, supported binding set, public configuration, origins, action manifest, Examples checksum and Knowledge content.
7. Generate a new project under `.generated/<worker>` using the current official Factory runtime template.
8. Restore the remote account/connection, settings, Actions, Examples, embedded or KV Knowledge, rate-limit namespace, KV namespace, budget settings, observability and supported Worker metadata.
9. Record the KV active revision when applicable, mark the project as recovered, and save the verified remote fingerprint as its initial remote baseline.
10. Open the new local project in Manage. No Cloudflare write operation is performed.

## Recoverable information

| Component | Recovery source |
|---|---|
| Worker identity and account | Exact selected account + remote Worker inventory |
| Business, provider and model | Non-secret Worker settings bindings |
| Allowed origins | `ALLOWED_ORIGINS` / legacy `ALLOWED_ORIGIN` bindings |
| Actions | `CLIENT_ACTIONS_JSON` binding, validated against the Factory action contract |
| Embedded Knowledge | Static literals recovered from the deployed module bundle |
| KV Knowledge | Active `knowledge:active` value and its verified revision from the bound KV namespace |
| Examples | Static `falcoExamplesJson` literal and `FALCO_EXAMPLES_SHA` checksum |
| Fallback configuration | Public fallback settings and secret-binding presence metadata |
| Rate limiting and budget | Supported Worker bindings and public configuration |
| Observability and supported settings | Worker settings API |
| Remote baseline | Verified deployment/version/settings/bindings fingerprint |

Downloaded code is parsed only for known static data. It is never imported, evaluated or executed by Factory.

## Secrets and customizations

- Cloudflare secret values are not readable through the supported management API and are never written into local files.
- Factory records whether the primary provider secret and fallback secret are present. If the primary secret is absent, managed deployment/update is blocked until the user enters a key locally.
- Additional custom secret bindings may remain remote-only; the UI warns that their values were not exported.
- Unknown non-secret bindings (R2, service, custom Durable Object, etc.) and unsupported deployment settings (routes, assets, custom build pipelines, tail consumers) fail closed because silently omitting them would create an incomplete project.
- A runtime newer than this Factory release fails closed. A same-version source fingerprint is compared against the complete known Factory-generated source set, not just the bare runtime modules; unknown extra/custom source still fails closed.
- Older runtimes can be materialized with the current official template, with an explicit runtime-upgrade warning. The next update would include that runtime upgrade. The exact official Factory 1.12.31 provider-source pair is retained as a reviewed historical template and is recognized as `known-legacy`; it is reconstructed with the current template and marked for source upgrade even though both releases report runtime `1.14.0`.
- Legacy deployments without a runtime source consistency marker may be reconstructed when the runtime is recognizable, but are marked `legacy-unverified`; Factory cannot prove that arbitrary runtime edits are identical.
- A split/partially active deployment, invalid content, unreadable KV, missing Examples checksum where required, ambiguous static literals or a remote fingerprint change during reading stops recovery.

## Remote runtime source consistency marker for new deployments

Newly generated projects include three non-secret plain-text bindings:

- `FALCO_FACTORY_VERSION`
- `FALCO_RUNTIME_VERSION`
- `FALCO_RUNTIME_MANIFEST_SHA`

The runtime source consistency marker is calculated from the deployed project’s local runtime/source manifest, including additional files under `src/`. The two Factory-generated, recoverable content modules (`src/business-context.mjs` and `src/examples-data.mjs`) are reconstructed from verified deployed Knowledge and Examples before comparison. Their filesystem enumeration order is normalized by checking both possible generated-file orders. Any additional custom source file, altered generated content, or unknown runtime fingerprint still fails closed. The exact 1.12.31 provider source is also checked against retained historical source files and is reported as `known-legacy`; the recovered local project uses the current official template and requires a source upgrade before updating. The local recovered project receives the current local source fingerprint, not the remote legacy value. This is a non-secret consistency marker stamped by Factory, not a cryptographic signature; a manual Cloudflare code edit that leaves the binding unchanged is not independently detectable by this marker.

## Safety invariants

- Load is a Cloudflare read-only workflow plus local file creation.
- It never deploys, updates, deletes or changes the remote Worker, KV data, secrets or bindings.
- It never overwrites an existing local project; existing projects use the separate guarded refresh flow.
- It saves a remote baseline only after the reconstructed local project has been read back and compared with the recovered content.
- Failed recovery removes only the incomplete local project it created and leaves the remote Worker untouched.
- Unknown outcomes are not retried automatically.

## Tests

Primary regression coverage:

- `tests/projects/project-refresh.test.mjs`
- `tests/cloudflare/lifecycle.test.mjs`
- `tests/projects/roadmap.test.mjs`
- `falco-qa/falco-studio-copilot-v2/tests/handler/actions.test.mjs`

The tests cover embedded and KV Knowledge, Actions, Examples checksum, account/profile, remote baseline, provider secret presence, runtime source consistency marker, unsupported bindings, existing local folder protection, the Studio Load API and Copilot reporting. Real Cloudflare integration still requires an explicitly authorized manual test against a disposable Worker.
