# Repository structure and cleanup migration

**Baseline:** Factory 1.12.7 / Release K, including Copilot action-contract parity with the approved 14-action manifest, accurate UI versioning and Examples metadata, clearer capacity precision and accurate proposal-rejection messaging; Release J introduced continuation timeout recovery, ordered fallback credential wiring, per-attempt telemetry and workflow step-accounting fixes. Worker runtime target: 1.13.0; action protocol v3 and 14 action IDs remain stable.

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
│   ├── providers/               # Provider integrations and diagnostics
│   ├── studio/                  # Studio HTTP/launch/telemetry
│   ├── test-lab/                # Isolated previews
│   └── shared/                  # Config, smoke, ZIP and common primitives
├── ui/                          # Studio browser application
├── templates/worker/            # Worker runtime source
├── frontend-kit-template/       # Exported client / integration toolkit
├── copilot/                     # Current Copilot configuration inputs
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
    ├── architecture/            # Architecture decisions
    ├── copilot/                 # Current integration and product specs
    │   └── status/              # Investigation, experiments, acceptance
    ├── qa/                      # Testing and use-case discovery
    ├── releases/                # Release notes and historical README
    ├── upgrades/                # Version-specific upgrade instructions
    └── archive/legacy-patches/  # Old installers / patch instructions
```

## What moved and why

| Previous location | New location |
|---|---|
| `RELEASE_A.md` through `RELEASE_E.md` | `docs/releases/` |
| Previous root `README.md` | `docs/releases/FACTORY_HISTORY.md` (root README rewritten as a short index) |
| Previous root `INSTALL.md` | `docs/archive/legacy-patches/INSTALL_RELEASE_E.md` (root INSTALL rewritten for this complete archive) |
| Old root `.txt` installers, manifests, validation notes and patch `.md` files | `docs/archive/legacy-patches/` |
| Flat Cloudflare and Test Lab docs | `docs/guides/` |
| Flat Copilot integration and product docs | `docs/copilot/` |
| Flat Copilot investigation, experiment, status and acceptance docs | `docs/copilot/status/` |
| Flat QA and discovery docs | `docs/qa/` |
| `falco-qa/falco-studio-copilot/` inactive package | `falco-qa/archive/falco-studio-copilot-legacy-root/` |
| 47 earlier reports in `falco-qa/falco-studio-copilot-v2/reports/` | `falco-qa/archive/reports/falco-studio-copilot-v2/` |
| `ui/index.html.v193-boot-hotfix.bak` | Omitted from clean source; recoverable from the unchanged input ZIP |

The original pre-recreation archive remains untouched. Archived evidence preserves recorded original paths and is not an executable active package. Some historical patch file lists therefore intentionally refer to the layout at the time of that release.

## Second pass: domain-based backend and tests

All 51 formerly flat backend modules and 47 formerly flat regression test files have moved into the domain directories above. Existing behavior and public interfaces are preserved; imports, module-relative root calculations, QA source references and test commands were updated. The active QA discovery catalog and capability-gaps evidence use the new source paths, and their product-spec fingerprints have been recalculated. Historical archive snapshots are unchanged. See [the complete path migration map](DOMAIN_PATH_MIGRATION.md).

`npm test` discovers tests in the domain folders. Use `npm run check` for core no-live-provider QA plus both Examples checks, or `npm run test:copilot`, `test:studio`, `test:cloudflare`, `test:projects`, `test:runtime`, `test:providers`, `test:lab`, and `test:tooling` for focused suites. Place new regression tests in a domain directory. The E2E commands retain their existing paths and are run separately.

## What deliberately stayed put

Worker templates, exported frontend kit layout, Studio UI asset URLs, Windows launcher and script paths, active QA package identity and Copilot configuration paths remain stable. Backend modules are internal; external developer scripts that directly import old flat `lib/` paths must migrate using the map. No compatibility shims are included, so the repository has only one canonical source location per module.

The registered Worker is still `falco-studio-copilot` and the registered local package is `falco-studio-copilot-v2/`. The `-v2` suffix is not a second Cloudflare Worker. Manual acceptance is partial as of the December 4 handoff; remote inspection/load, multi-step continuation, live fallback and full 24-point completion remain outstanding. The Spanish Examples candidate still requires explicit import into the actual local project.

## Release hygiene

The release packager now allows only the intended root files, skips backup/scratch files and does not include newly generated active QA run reports. Previously supplied historical evidence has been kept in the archive area. Review archived evidence before public distribution. Never package `.generated/`, `.falco-connections.json`, `.falco-operations/`, `.falco-test-lab/`, `.wrangler/`, environment files, private credentials, `node_modules/` or `dist/`.

New docs go under the corresponding `docs/` category. New runtime reports go in the active package's `reports/` directory, and old evidence can be archived intentionally after review. Avoid placing another patch README, installer note or temporary backup at the repository root.

## Migrating an existing Windows installation

Follow the [current install guide](../INSTALL.md). Extract the complete archive to a clean sibling folder rather than overlaying the old repository; an overlay cannot remove old paths. Preserve local project state and private files separately, verify path-dependent recovery records and account assignments, and keep the original directory as a rollback until the new Studio passes local checks. This cleanup does not run Cloudflare operations or migrate local user files automatically.


## Remote project rehydration

`Manage → Load Worker` now reconstructs a missing local project for supported Factory-managed Workers. See [Remote project recovery](architecture/REMOTE_PROJECT_RECOVERY.md) for the exact recoverable fields, runtime fingerprint, secret boundaries and fail-closed cases.
