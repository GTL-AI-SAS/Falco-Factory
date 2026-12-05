# Falco Factory — Release C (v1.11.8)

**Baseline:** exact `Falco-Factory-Release-B-v1.11.7.zip`. Factory 1.11.8, Worker runtime unchanged at 1.11.2, action protocol 3. No new infrastructure, provider changes, deployment, secret rotation, account change or live model requests. Release C is a data-and-validation release: the generic Examples runtime introduced in Release B is unchanged. Library version 1.0.0, schema 1.0.

## Deliverables

- Full repository ZIP (Releases A–C).
- Surgical checksum-verified patch against Release B, with backups and conflict detection.
- Standalone `examples.json`, identical to the canonical `copilot/examples.json` in the repository.
- Offline library validator and four new deterministic regression tests.
- This guide and [copilot/EXAMPLES_README.md](../../copilot/EXAMPLES_README.md).

## Coverage and content

| Canonical use case | Approval | Demonstrations |
|---|---|---:|
| UC-STUDIO-NAVIGATE | Approved | 5 |
| UC-STUDIO-CREATE-CONFIGURE | Approved | 5 |
| UC-STUDIO-CONNECTIONS-LIST | Approved | 5 |
| UC-STUDIO-CONNECTIONS-VERIFY | Approved | 5 |
| UC-STUDIO-PROJECTS-LIST | Approved | 5 |
| UC-STUDIO-PROJECT-INSPECT | Approved | 5 |
| UC-STUDIO-WORKERS-DISCOVER | Approved | 5 |
| UC-STUDIO-WORKER-INSPECT | Approved | 5 |
| UC-STUDIO-WORKER-LOAD | Approved | 5 |
| UC-STUDIO-PROJECT-REMOTE-STATE | Approved | 5 |
| UC-STUDIO-PROJECT-OPERATIONS | Approved | 5 |
| UC-STUDIO-PROJECT-RUN-CURRENT | Draft; preparation/safety only | 5 |
| UC-STUDIO-PROJECT-DELETE-LOCAL | Draft; preparation/safety only | 5 |
| UC-STUDIO-TEST-LAB-START | Draft; preparation/safety only | 5 |
| UC-REMOTE-WORKER-LOAD-FLOW | Approved | 5 |
| UC-LOCAL-PROJECT-REVIEW-FLOW | Approved | 5 |
| UC-CREATE-FROM-OTHER-TAB | Approved | 5 |
| UC-CREATE-FROM-CREATE | Approved | 5 |
| **Total** | **15 approved / 3 draft** | **90** |

Stages: 18 initial request, 26 action-result, 18 clarification, 17 failure, eight cancellation, three confirmation. All examples use synthetic data, with bilingual prompts and replies where useful. No production permissions were added. The draft mutation actions remain registered in the existing manifest, but none are proposed in these demonstrations; this is behavioral guidance rather than a host-enforced draft permission gate. The original manifest, use-case catalog, simulation fixtures, existing live tests, instructions and knowledge are unchanged.

## Storage and inference

- Library normalized serialized size: 80,549 UTF-8 bytes.
- Generated Examples source including escaping: 89,178 bytes (about 87.1 KiB).
- Using the repository's existing canonical Copilot instructions and knowledge, the available embedded Examples budget is 241,446 bytes, leaving 152,268 bytes after storing this library. Actual deployed content may differ. The KV mode independently fits the same library within 256,000 bytes. Actions have their separate binding limit as implemented in the existing contract.
- Default retrieval: enabled on explicit import, max 3 examples and 2,000 estimated tokens. It is normal to select fewer than three under the token budget or when no relevant example exists. No extra inference calls. Retrieval remains lexical and stage-aware; it is not guaranteed to find the ideal example for every novel request. Normalized library SHA-256: `387fd349a8b6009cc15408f503f63a09cfe0495fbf5a3f320cdf5c8a0bed6f9b`.

## Installation

Close Studio. Back up the entire Factory installation and local project/connection/operations/Test Lab data. Extract the patch separately. From PowerShell in the existing Factory root (v1.11.7):

```powershell
node "C:\path\to\patch\apply-release-c.mjs" .
npm.cmd run falco:check-examples
npm.cmd run falco:qa:core:v2
```

The patch is a source update, not a deploy. It verifies every input/replacement hash, refuses conflicting edits before making changes and backs up changed files. Reapplying an already installed patch is safe. For clean installation, extract the complete repository rather than overwriting your local project data. No runtime change from Release B is necessary. To activate the library, follow [copilot/EXAMPLES_README.md](../../copilot/EXAMPLES_README.md) and explicitly import it into the existing `falco-studio-copilot` project, then review and authorize the Manage update. No auto import is performed on installation. This prevents silently replacing custom libraries or contaminating the no-examples baseline.

## Tests executed

- `npm run falco:check-examples`: passed, 90 examples / 18 use cases, checksum and both storage modes validated.
- `node --test tests/release-c.test.mjs`: 4 passed, 0 failed, 0 skipped.
- `npm run falco:qa:core:v2`: 392 Factory tests passed, 1 skipped (native Windows launcher), 18 QA contract tests, 6 handler tests and 18 simulated workflow tests passed. Total **434 passed / 0 failed / 1 skipped**. Includes all 4 new tests; do not add them again to the total. Manifest sync check and QA validation passed.
- All 18 targeted retrieval probes found their expected use case among the selected examples. Stage matching checked for successful completion, cancellation and unknown import result. Unrelated query, disabled retrieval, count and context budget were checked.
- Full-library local generation, read, static remote-source checksum recovery and mocked request payloads for all three provider adapters passed. Examples were never inserted as actual conversation messages or action results.

No live provider benchmark, real Cloudflare deployment, or full browser E2E was performed. The tests verify structure, retrieval and integration, not increased intelligence. The existing production benchmark remains unchanged and explicitly authorized. Release A's duplicate prevention is unchanged. Release D remains provider fallback; Release E remains controlled experiments, independent held-out variations, real-model comparison and comprehensive browser/live verification.

## Modified/new source files

- `README.md`
- `INSTALL.md`
- `RELEASE_C.md`
- `copilot/README.md`
- `copilot/EXAMPLES_README.md`
- `copilot/examples.json`
- `scripts/check-copilot-examples.mjs`
- `tests/release-c.test.mjs`
- `tests/cli.test.mjs` (version assertion)
- `lib/args.mjs` (Factory version)
- `package.json` (version and offline check command)
- `package-lock.json` (version metadata; dependencies unchanged)
