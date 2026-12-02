# Falco Factory v1.11.0 — Per-Falco QA and sequential action workflows

## Highlights

- Adds a persistent per-Falco QA package generated with every frontend-kit export.
- Generates draft user-use-case candidates from the exported action manifest, plus action coverage and deterministic fixtures.
- Adds a versioned QA specification, manifest fingerprinting, drift detection and a safe `falco qa sync` workflow that preserves approved cases.
- Adds `falco qa list|validate|sync|contract|simulate|browser|live` and a self-contained `falco-qa/cli.mjs` for exported kits.
- Adds deterministic contract and workflow simulation tests that make zero model/provider calls.
- Adds a strictly gated live-evaluation runner. Live runs require a configured staging/isolated target, a suite, a mandatory request budget, `--confirm-live`, and typing the exact Worker name in an interactive terminal.
- Adds bounded sequential action continuation (protocol v3). Successful action results may lead to one next proposal; each proposal is independently validated and confirmed. Error, cancellation and unknown results stop the workflow. The client preserves the original user goal and compact result history, caps workflows at five actions and rejects repeated identical actions.
- Updates Falco Studio Copilot with a 14-action contract, `studio.create.configure`, explicit active-view context, and a two-step Create workflow from Manage/Connections. The local proxy negotiates the deployed Worker protocol and safely downgrades to v2 when needed.
- Keeps protocol v2 single-action behavior for older deployed Workers. Frontend-kit export detects the advertised Worker protocol from `/health` and falls back to v2 when the capability is unavailable.

## Safety

- QA packages are repository artifacts and are not deployed to Cloudflare or stored in Worker Instructions/Knowledge.
- Generated use cases start as `draft`; the integration agent must review and approve them.
- Contract and simulation suites use deterministic local fixtures.
- Browser suites must mock `/chat` and host APIs by default.
- Live evaluation never runs from normal `npm test`, build, deployment, startup or chat. The live helper has a process-local request budget and no automatic retries.
- No Cloudflare Worker was deployed by this release implementation.

## Validation

The release is validated using the full Node test suite plus the per-Falco QA package contract and simulation suites. Final validation: `npm test` — 346 tests, 345 passed, 0 failed, 1 skipped. Per-Falco contract suite — 3/3 passed. Per-Falco simulation suite — 18/18 passed. Browser E2E — 2 skipped because Playwright/browser binaries were unavailable in the build environment. Live evaluations were not run; the live gate correctly refused because no staging/isolated target was configured.
