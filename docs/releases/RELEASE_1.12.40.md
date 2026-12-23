# Release AR — Falco Factory 1.12.40

## Safe remote project recovery for generated source manifests

Release AR fixes a false-positive runtime mismatch during Manage → Load Worker / Copilot `studio.worker.load` recovery.

### Root cause

The deployment fingerprint includes the canonical Worker runtime and the two Factory-generated source modules `src/business-context.mjs` and `src/examples-data.mjs`. Recovery previously compared that complete deployment fingerprint with a hash of only the bare runtime template. Normal Factory-generated Workers therefore appeared to have unknown/custom source even when their runtime was untouched.

Separately, Factory 1.12.32 changed the official `src/providers/orchestrator.mjs` and `src/providers/shared.mjs` modules while retaining Worker runtime version `1.14.0`. A Worker deployed by Factory 1.12.31 consequently reported the same runtime version as current Factory while carrying the exact, legitimate earlier source fingerprint.

### Changes

- Reconstruct the two known Factory-generated source modules from verified deployed Knowledge and Examples before checking the full source fingerprint.
- Recognize both filesystem enumeration orders for those generated files, preserving compatibility with Windows and POSIX deployments.
- Retain the exact official Factory 1.12.31 provider modules under `lib/runtime/compatibility/factory-1.12.31/` and recognize only the exact reviewed historical fingerprint.
- Mark that historical source as `known-legacy`; reconstruct locally with the current official template and require an explicit runtime-source review before the next update, even though both releases report runtime `1.14.0`.
- Continue refusing arbitrary extra `src` modules, altered generated source, unknown fingerprints, unsupported bindings and newer runtimes. No compatibility bypass was added.
- Improve Studio and Copilot messaging so a known official historical runtime is not incorrectly described as unverified custom code.

### Validation

- Project recovery tests cover both generated-file orders, actual deployment-produced fingerprints, exact Factory 1.12.31 source recognition, current-template source upgrade metadata and rejection of additional custom source.
- `tests/projects/project-refresh.test.mjs`: 23/23 passed.
- `tests/runtime/runtime-upgrades.test.mjs`: 5/5 passed.
- No Cloudflare account, remote Worker, provider API or deployment was accessed during this implementation.

### Upgrade

Install Factory 1.12.40 in a fresh sibling directory and preserve the existing installation. Open Studio and retry Manage → Workers → Load Worker (or Copilot `studio.worker.load`). A matching current Worker should reconstruct normally. An exact Factory 1.12.31 Worker will load with a clear source-upgrade warning. Unknown/custom source will remain blocked.

No Copilot configuration re-import is required. No remote Worker deployment is required merely to load its local project.
