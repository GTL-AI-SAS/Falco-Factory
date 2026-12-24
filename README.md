# Samy Studio

**Version 1.13.0 · Release BA — Samy Studio, for Falcos and Foxes (Worker 1.16.2)**

Samy Studio creates, configures, tests and manages Cloudflare Worker assistants. Studio is the local application; the Worker runtime and the portable frontend Integration Kit are separate deliverables generated from this source.

## Start here

- [Release BA — Falco Studio becomes Samy Studio](docs/releases/RELEASE_1.13.0.md)
- [Release AZ — long workflow goals keep every step](docs/releases/RELEASE_1.12.48.md)
- [Release AY — Live AI model-failure recovery](docs/releases/RELEASE_1.12.47.md)
- [Release AX — remote Examples recovery compatibility](docs/releases/RELEASE_1.12.46.md)
- [Release AW — Live AI retry and recovery reliability](docs/releases/RELEASE_1.12.45.md)
- [Release AV — Separate Manual Showcase and qualification repair](docs/releases/RELEASE_1.12.44.md)
- [Release AU candidate — Full Fidelity observability](docs/releases/RELEASE_1.12.43.md)

- [Release AT — Studio boot dependency fix](docs/releases/RELEASE_1.12.42.md)
- [Release AS — deterministic context optimization and runtime 1.15.0](docs/releases/RELEASE_1.12.41.md)
- [Context optimization architecture](docs/architecture/CONTEXT_OPTIMIZATION.md)
- [Copilot benchmark](docs/releases/TOKEN_OPTIMIZATION_BENCHMARK_COPILOT_1.12.41.md) · [Falco Configuration benchmark](docs/releases/TOKEN_OPTIMIZATION_BENCHMARK_FALCO_CONFIGURATION_1.12.41.md)

- [Release AR — Safe remote project recovery for generated source manifests](docs/releases/RELEASE_1.12.40.md)
- [Release AQ — Manual acceptance with expandable operator guidance](docs/releases/RELEASE_1.12.39.md)
- [Release AP — Founder-first qualification UI](docs/releases/RELEASE_1.12.38.md) · [Implementation report](docs/releases/IMPLEMENTATION_REPORT_1.12.38.md)
- [Release AO — Live resume browser regression harness fix](docs/releases/RELEASE_1.12.37.md) · [Implementation report](docs/releases/IMPLEMENTATION_REPORT_1.12.37.md)
- [Release AN — exact-parameter mismatch diagnostics](docs/releases/RELEASE_1.12.36.md) · [Implementation report](docs/releases/IMPLEMENTATION_REPORT_1.12.36.md)
- [Release AM — Live AI resume authorization form recovery](docs/releases/RELEASE_1.12.35.md)

- [Release AL — exact alternative assertions for qualification](docs/releases/RELEASE_1.12.34.md) · [Implementation report](docs/releases/IMPLEMENTATION_REPORT_1.12.34.md) · [Authoring guide](docs/qa/ALTERNATIVE_ASSERTIONS.md)
- [Release AK — exact, backup-protected local runtime migration](docs/releases/RELEASE_1.12.33.md) · [Implementation report](docs/releases/IMPLEMENTATION_REPORT_1.12.33.md) · [Local-only repair guide](docs/guides/LOCAL_RUNTIME_REPAIR_1.12.33.md)
- [Release AJ — Live AI qualification reliability and resume fixes](docs/releases/RELEASE_1.12.32.md) · [Implementation report](docs/releases/IMPLEMENTATION_REPORT_1.12.32.md)
- [Release AI — Windows DPAPI subprocess lifecycle and qualification timeout fix](docs/releases/RELEASE_1.12.31.md) · [Implementation report](docs/releases/IMPLEMENTATION_REPORT_1.12.31.md)
- [Release AH — Windows DPAPI credential round-trip and Technical Gate fix](docs/releases/RELEASE_1.12.30.md) · [Implementation report](docs/releases/IMPLEMENTATION_REPORT_1.12.30.md)
- [Release AG — secure Live resume profile](docs/releases/RELEASE_1.12.29.md) · [Implementation report](docs/releases/IMPLEMENTATION_REPORT_1.12.29.md)
- [Release AF — complete Live AI checkpoint recovery](docs/releases/RELEASE_1.12.28.md) · [Implementation report](docs/releases/IMPLEMENTATION_REPORT_1.12.28.md)
- [Release AE — flaky scenario retry policy](docs/releases/RELEASE_1.12.27.md) · [Implementation report](docs/releases/IMPLEMENTATION_REPORT_1.12.27.md)
- [Release AD — provider-outage recovery and Studio UI fixes](docs/releases/RELEASE_1.12.26.md) · [Implementation report](docs/releases/IMPLEMENTATION_REPORT_1.12.26.md)

- [Release AC — semantic evaluator and frontend qualification standard](docs/releases/RELEASE_1.12.25.md) · [Implementation report](docs/releases/IMPLEMENTATION_REPORT_1.12.25.md)

- [Release AB — complete Live AI evidence and targeted diagnostics](docs/releases/RELEASE_1.12.24.md) · [Implementation report](docs/releases/IMPLEMENTATION_REPORT_1.12.24.md)
- [Release AA — Live qualification diagnosis and cancellation quality](docs/releases/RELEASE_1.12.23.md) · [Implementation report](docs/releases/IMPLEMENTATION_REPORT_1.12.23.md) · [Previous pacing and cancellation guide](docs/guides/LIVE_AI_PACING_AND_CANCELLATION.md)
- [Release X notes — runtime compatibility](docs/releases/RELEASE_1.12.20.md) · [Implementation report](docs/releases/IMPLEMENTATION_REPORT_1.12.20.md) · [Local-only runtime repair guide](docs/guides/LOCAL_RUNTIME_REPAIR_1.12.20.md)

- [Release W notes — Create/Edit redesign](docs/releases/RELEASE_1.12.19.md) · [Field inventory](docs/qa/CREATE_EDIT_FIELD_INVENTORY_v1.12.19.md) · [Manual retest guide](docs/qa/CREATE_EDIT_UI_MANUAL_RETEST_v1.12.19.md)
- Windows: extract the complete ZIP to a new directory and open **Samy Studio.exe** (or `main.cmd`). Requires Node.js 22.12.0 or newer.
- Developer: `npm ci`, then `npm run samy:ui`.
- Upgrading an existing installation? Read [INSTALL.md](INSTALL.md) before moving local projects or authentication settings.
- Deleted a local project? **Manage → Load Worker** can reconstruct supported Factory-managed Falcos from verified Cloudflare settings and content without deploying or modifying the remote Worker.
- Coding agents: read [AGENTS.md](AGENTS.md) before changing code.
- [Release M / Qualification candidate](docs/releases/RELEASE_M_QUALIFICATION.md) — configurable telemetry, Explorer MVP, local qualification gates and guarded preview promotion; remaining limitations documented.
- [Release K notes](docs/releases/RELEASE_K.md) — Copilot action contract parity, accurate Studio versioning, Examples metadata, capacity precision and proposal-rejection messaging.
- [Release J notes](docs/releases/RELEASE_J.md) — continuation timeout recovery, ordered fallback credential wiring, workflow step accounting and diagnostics.
- [Release I notes](docs/releases/RELEASE_I.md) — baseline orchestration recovery and ordered provider failover.
- [Documentation index](docs/README.md) — guides, Copilot, QA, release history and archived material.
- [Versioned Copilot import package](falco_configuration/README.md) — configuration-only package for the existing `falco-studio-copilot` Worker; importing it does not deploy.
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
| `copilot/` | Canonical Copilot authoring inputs and R2 reference snapshot |
| `falco_configuration/` | Versioned, import-ready Copilot configuration package (separate from authoring source) |
| `samy-qa/` | Per-Worker QA packages, test runners, schemas and archived evidence |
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
npm run samy:qa:browser:v2
npm run release
```

The active QA package is `samy-qa/falco-studio-copilot-v2/`. Remote project rehydration is documented in [REMOTE_PROJECT_RECOVERY.md](docs/architecture/REMOTE_PROJECT_RECOVERY.md). The actual Worker remains `falco-studio-copilot` — do not create a second Worker with the `-v2` suffix. Examples are independent configuration inputs; importing them does not publish a Worker. Live evaluation and deployment require explicit authorization. A skipped browser suite is not a pass.

## Local state (not source code)

`.generated/`, `.falco-connections.json`, `.falco-operations/`, `.falco-test-lab/`, `.wrangler/`, environment files and credentials must remain private. Preserve them when upgrading and never include them in a shared source ZIP. `node_modules/` and `dist/` are generated.

[Release history](docs/releases/FACTORY_HISTORY.md) · [Cleanup and migration map](docs/REPOSITORY_STRUCTURE.md)
