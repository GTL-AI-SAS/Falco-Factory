# Repository structure and cleanup migration

**Baseline:** Factory 1.12.41 / Release AS (Worker runtime 1.15.0 adds deterministic context retrieval, selected action schemas and request-level usage diagnostics; runtime upgrades remain exact-fingerprint and backup-protected); Release AQ (founder-first production gates, eight core manual checks with expandable operator instructions, and reviewed presentation-only evidence preservation); Release AO (Live resume browser regression scenario is exported as an executable function and invoked by Playwright; this fixes a test-harness false negative without changing production behavior); Release AN (failed exact parameter alternatives report only field-level mismatch names through the redacted Live AI trace and Studio detail UI; exact matching and all qualification safety gates remain strict); Release AL (Live AI qualification supports bounded exact `paramsAnyOf` action-parameter alternatives and additive `anyOf` response assertion groups; all action IDs, step order, confirmation, result-status and mandatory safety assertions remain strict; selected alternatives are reported without parameter values); Release AK (exact 1.12.31 Copilot orchestrator/shared fingerprints are paired into a reviewed local runtime migration profile; the local repair creates a recovery backup, refreshes the runtime manifest and verifies exact template equality without Cloudflare calls or deployment; unknown/customized source remains blocked); Release AJ (local Live AI qualification uses 30s/15s/90s provider budgets, 5s scenario and 1s turn pacing, bounded transient retries, transport diagnostics and credential-vault-independent checkpoint resume; 1.12.31 interrupted checkpoints retain a pinned compatibility path); Release AI (Windows DPAPI subprocess lifecycle is bounded, stdin is closed, stderr is drained and timed-out children are terminated, with cross-platform lifecycle regression coverage); Release AH (Windows DPAPI credential persistence awaits asynchronous encryption/decryption correctly; Windows Technical Gate executes the real credential round-trip regression instead of skipping it); Release AG (secure saved Live qualification profiles and one-click credential-backed resume); Release AF (Live AI checkpoint recovery preserves completed PASS/FAIL/INCONCLUSIVE outcomes and resumes remaining scenarios after provider outages/cancellation without changing the final gate; Release AE bounded flaky Live scenario retries, attempt history and checkpoint-safe retry continuation; Release AD provider-outage recovery and responsive Test Lab/evaluator UI; Release AC independent semantic qualification evaluator and frontend-kit TESTS.json authoring standard; Release AB persistent Live scenario ledger, bounded full event journal and targeted diagnostic-only runs; Release AA redacted failed-scenario action traces, semantic cancellation/no-side-effect assertions, and scenario diagnostics in the Live AI panel; Release Z scenario/turn pacing outside provider timeouts, separate Worker-chat/provider-HTTP accounting, adaptive quota waits and cancellation-safe request scheduling remain intact; Release X runtime compatibility hotfix on the Release W UI baseline). Create and Edit use a shared five-area configuration architecture, clear local-vs-remote side-effect labels, a persistent Create context strip, frontend greeting previews, explicit Manage content/AI-settings dirty states and automatic model catalog discovery after key readiness. Release V paced Live AI Qualification remains intact: serial provider requests, configurable pacing, Retry-After/exponential backoff, per-provider cooldowns, pause/resume/cancel and hash-bound resumable checkpoints. Only selected keys reach a restricted local child process; outputs are redacted and transient references cleared. Worker runtime target: 1.15.0; deterministic context retrieval and selective action schemas; action protocol v3 retains the original 14 action IDs and adds `studio.ui.navigate_to` for local semantic UI navigation (15 actions total).

## Layout

```text
Falco Factory/
├── Falco Studio.exe             # Windows entrypoint; keep at root
├── main.cmd                     # Windows fallback entrypoint
├── AGENTS.md                    # Coding agent rules and architecture map
├── README.md                    # Start here
├── INSTALL.md                   # Current install / upgrade only
├── package.json
├── package-lock.json
├── .github/                     # CI
├── assets/                      # Brand and application assets
├── bin/                         # CLI entrypoints
├── lib/                         # Factory backend
│   ├── cloudflare/              # Account/auth/deploy/remote state
│   ├── projects/                # Local project lifecycle/persistence
│   ├── runtime/                 # Runtime, contracts, knowledge, kit
│   │   └── compatibility/       # Exact reviewed historical runtime source profiles (1.12.31 and 1.14.0 core snapshots)
│   ├── providers/               # Provider integrations and diagnostics
│   ├── studio/                  # Studio HTTP/launch/telemetry
│   ├── test-lab/                # Isolated previews
│   └── shared/                  # Config, smoke, ZIP and common primitives
├── ui/                          # Studio browser application
├── templates/worker/            # Worker runtime source
├── frontend-kit-template/       # Exported client / integration toolkit
├── copilot/                     # Canonical Copilot authoring inputs + R2 reference
├── falco_configuration/         # Versioned import-ready Copilot configuration package
├── examples/                    # Sample project configurations
├── scripts/                     # Build, launch and release tooling
├── tests/                       # Domain regression suites and E2E
│   ├── cloudflare/
│   ├── projects/
│   ├── runtime/
│   ├── providers/
│   ├── studio/
│   ├── copilot/
│   ├── test-lab/
│   ├── tooling/
│   ├── e2e/
│   ├── fixtures/
│   └── helpers/
├── falco-qa/
│   ├── registry.json            # Active Worker identity mapping
│   ├── falco-studio-copilot-v2/  # Only active Copilot QA package
│   │   └── reports/             # New local output, not packaged
│   ├── lib/                     # QA implementation
│   ├── schemas/                 # Contracts and validation
│   ├── templates/               # Generated QA package templates
│   └── archive/                 # Inactive snapshots + old reports
└── docs/
    ├── README.md                # Documentation index
    ├── guides/                  # Studio and Cloudflare operation
    ├── architecture/            # Architecture decisions + backend/test path migration map
    ├── copilot/                 # Current integration and product specs
    │   └── status/              # Investigation, experiments, acceptance
    ├── qa/                      # Testing and use-case discovery
    ├── releases/                # Release notes and historical README
    ├── upgrades/                # Version-specific upgrade instructions
    └── archive/
        ├── copilot-configurations/ # Recovered historical configuration snapshots
        ├── legacy-patches/       # Old installers / patch instructions
        └── release-candidates/   # Superseded, incomplete release candidates
```

## What moved and why

| Previous location | New location |
|---|---|
| `RELEASE_A.md` through `RELEASE_E.md` | `docs/releases/` |
| Previous root `README.md` | `docs/releases/FACTORY_HISTORY.md` (root README rewritten as a short index) |
| Previous root `INSTALL.md` | `docs/archive/legacy-patches/INSTALL_RELEASE_E.md` (root INSTALL rewritten for this complete archive) |
| Old root overlay/patch notes | `docs/archive/legacy-patches/` |
| Root-level Copilot configuration 1.2.1 artifacts | Canonical authoring files in `copilot/`, import package in `falco_configuration/`, and the incomplete historical snapshot in `docs/archive/copilot-configurations/1.2.1-recovered/` |
| Historical Factory 1.12.31 provider runtime source | `lib/runtime/compatibility/factory-1.12.31/` |
| Pre-optimization Worker 1.14.0 core runtime sources | `lib/runtime/compatibility/factory-1.14.0/` (exact source used only for guarded historical fingerprint verification) |
| Redundant root-level Copilot notes and manifests | Removed from the root after verifying canonical package/archive copies; current sources remain under `copilot/` and `falco_configuration/` |
| `Falco_Configuration/` | `falco_configuration/` (lowercase canonical path used by the release packager) |
| Duplicate root `docs/DOMAIN_PATH_MIGRATION.md` | `docs/archive/DOMAIN_PATH_MIGRATION-legacy-root.md`; canonical architecture copy remains under `docs/architecture/` |
| `docs/RELEASE_L_CANDIDATE.md` | `docs/archive/release-candidates/` |
| Legacy QA snapshot `falco-studio-copilot-legacy-root/` | `falco-qa/archive/legacy-snapshots/`; retained outside the discoverable current package |
| Flat Cloudflare and Test Lab docs | `docs/guides/` |
| Flat Copilot integration and product docs | `docs/copilot/` |
| Flat Copilot investigation, experiment, status and acceptance docs | `docs/copilot/status/` |
| Flat QA and discovery docs | `docs/qa/` |
| `falco-qa/falco-studio-copilot/` inactive package | `falco-qa/archive/falco-studio-copilot-pre-recreation/` |
| 47 earlier reports in `falco-qa/falco-studio-copilot-v2/reports/` | `falco-qa/archive/reports/falco-studio-copilot-v2/` |
| `ui/index.html.v193-boot-hotfix.bak` | Omitted from clean source; recoverable from the unchanged input ZIP |

The supplied ZIP remains untouched. Archived evidence preserves recorded original paths and is not an executable active package. The legacy QA snapshot was moved under `falco-qa/archive/legacy-snapshots/` so it remains available without being discoverable as an active QA package. Some historical patch file lists therefore intentionally refer to the layout at the time of that release.

## Second pass: domain-based backend and tests

All 51 formerly flat backend modules and 47 formerly flat regression test files have moved into the domain directories above. Existing behavior and public interfaces are preserved; imports, module-relative root calculations, QA source references and test commands were updated. The active QA discovery catalog and capability-gaps evidence use the new source paths, and their product-spec fingerprints have been recalculated. Historical QA evidence was preserved while the duplicate snapshot directory was consolidated. See [the complete path migration map](architecture/DOMAIN_PATH_MIGRATION.md).

`npm test` discovers tests in the domain folders. Use `npm run check` for core no-live-provider QA plus both Examples checks, or `npm run test:copilot`, `test:studio`, `test:cloudflare`, `test:projects`, `test:runtime`, `test:providers`, `test:lab`, and `test:tooling` for focused suites. Place new regression tests in a domain directory. The E2E commands retain their existing paths and are run separately.

## What deliberately stayed put

Worker templates, exported frontend kit layout, Studio UI asset URLs, Windows launcher and script paths, active QA package identity and canonical Copilot authoring paths remain stable. `copilot/` is the authoring source; `falco_configuration/` is a separate versioned import package and must not be treated as a second source of truth. The R2 reference snapshot under `copilot/r2-reference/` is retained for comparison, not automatic import. Backend modules are internal; external developer scripts that directly import old flat `lib/` paths must migrate using the map. No compatibility shims are included, so the repository has only one canonical source location per module.

The registered Worker is still `falco-studio-copilot` and the registered local package is `falco-studio-copilot-v2/`. The `-v2` suffix is not a second Cloudflare Worker. Manual acceptance is partial as of the December 4 handoff; remote inspection/load, multi-step continuation, live fallback and full 24-point completion remain outstanding. The Spanish Examples candidate still requires explicit import into the actual local project.

## Release hygiene

The release packager allows only the intended root files, includes the lowercase `falco_configuration/` package, skips backup/scratch files and excludes newly generated active QA run reports. Historical evidence is kept in the archive area. The supplied local `.falco-connections.json` was removed from this clean source tree; private connection state must remain outside distributable archives. Never package `.generated/`, `.falco-connections.json`, `.falco-operations/`, `.falco-test-lab/`, `.wrangler/`, environment files, private credentials, `node_modules/` or `dist/`.

New docs go under the corresponding `docs/` category. New runtime reports go in the active package's `reports/` directory, and old evidence can be archived intentionally after review. Avoid placing another patch README, installer note or temporary backup at the repository root.

## Migrating an existing Windows installation

Follow the [current install guide](../INSTALL.md). Extract the complete archive to a clean sibling folder rather than overlaying the old repository; an overlay cannot remove old paths. Preserve local project state and private files separately, verify path-dependent recovery records and account assignments, and keep the original directory as a rollback until the new Studio passes local checks. This cleanup does not run Cloudflare operations or migrate local user files automatically.


## Remote project rehydration

`Manage → Load Worker` now reconstructs a missing local project for supported Factory-managed Workers. See [Remote project recovery](architecture/REMOTE_PROJECT_RECOVERY.md) for the exact recoverable fields, runtime fingerprint, secret boundaries and fail-closed cases.
