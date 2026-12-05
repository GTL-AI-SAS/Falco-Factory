# Falco Factory Studio

**Version 1.12.7 · Release K Copilot contract parity and Studio acceptance fixes**

Falco Factory creates, configures, tests and manages Cloudflare Worker assistants. Studio is the local application; the Worker runtime and the portable frontend Integration Kit are separate deliverables generated from this source.

## Start here

- Windows: extract the complete ZIP to a new directory and open **Falco Studio.exe** (or `main.cmd`). Requires Node.js 22.12.0 or newer.
- Developer: `npm ci`, then `npm run falco:ui`.
- Upgrading an existing installation? Read [INSTALL.md](INSTALL.md) before moving local projects or authentication settings.
- Deleted a local project? **Manage → Load Worker** can reconstruct supported Factory-managed Falcos from verified Cloudflare settings and content without deploying or modifying the remote Worker.
- Coding agents: read [AGENTS.md](AGENTS.md) before changing code.
- [Release K notes](docs/releases/RELEASE_K.md) — Copilot action contract parity, accurate Studio versioning, Examples metadata, capacity precision and proposal-rejection messaging.
- [Release J notes](docs/releases/RELEASE_J.md) — continuation timeout recovery, ordered fallback credential wiring, workflow step accounting and diagnostics.
- [Release I notes](docs/releases/RELEASE_I.md) — baseline orchestration recovery and ordered provider failover.
- [Documentation index](docs/README.md) — guides, Copilot, QA, release history and archived material.
- Failed operation? Open **Release Log → Raw diagnostics** to inspect redacted Wrangler stdout/stderr and download a report.
- Want to test the build without publishing? Use **Manage → Runtime diagnostics → Validate local bundle · no deploy**.
- [Current Copilot engineering handoff](docs/releases/RELEASE_J.md) · [Manual acceptance status (partial; 24 checks tracked)](docs/copilot/status/COPILOT_MANUAL_ACCEPTANCE_2026-12-04.md).

## Repository map

| Location | Responsibility |
|---|---|
| `bin/`, `lib/` | CLI and domain-based Factory backend ([module map](docs/REPOSITORY_STRUCTURE.md)) |
| `ui/`, `assets/` | Studio frontend and brand assets |
| `templates/worker/` | Generated Cloudflare Worker runtime |
| `frontend-kit-template/` | Portable integration frontend, contracts and agent guides |
| `copilot/` | Canonical Copilot actions, instructions, knowledge and Examples |
| `falco-qa/` | Per-Worker QA packages, test runners, schemas and archived evidence |
| `tests/` | Domain-based regression suites, separate E2E and fixtures |
| `scripts/` | Build, launch, validation and release tooling |
| `examples/` | Sample Falco configurations |
| `docs/` | All product, technical, operational and historical documentation |

## Development and validation

```sh
npm run check
# Focused suite (example):
npm run test:copilot
npx playwright install chromium
npm run falco:qa:browser:v2
npm run release
```

The active QA package is `falco-qa/falco-studio-copilot-v2/`. Remote project rehydration is documented in [REMOTE_PROJECT_RECOVERY.md](docs/architecture/REMOTE_PROJECT_RECOVERY.md). The actual Worker remains `falco-studio-copilot` — do not create a second Worker with the `-v2` suffix. Examples are independent configuration inputs; importing them does not publish a Worker. Live evaluation and deployment require explicit authorization. A skipped browser suite is not a pass.

## Local state (not source code)

`.generated/`, `.falco-connections.json`, `.falco-operations/`, `.falco-test-lab/`, `.wrangler/`, environment files and credentials must remain private. Preserve them when upgrading and never include them in a shared source ZIP. `node_modules/` and `dist/` are generated.

[Release history](docs/releases/FACTORY_HISTORY.md) · [Cleanup and migration map](docs/REPOSITORY_STRUCTURE.md)
