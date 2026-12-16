# Falco QA Infrastructure

Per-Falco product discovery records, use-case specifications, action coverage, deterministic handler/workflow tests, browser E2E and explicitly gated live reasoning evaluations.

Run `node falco-qa/cli.mjs list` from the host project root. Use `node falco-qa/cli.mjs product --worker falco-studio-copilot` to inspect draft product scope. The CLI registry maps the actual Worker name to its QA package directory, so a package revision does not need to share the Worker folder name.

## Active Copilot integration

- Actual Cloudflare Worker: `falco-studio-copilot` (the new Worker was created in Studio under the same name after the previous deployment was deleted).
- Active QA package: `falco-studio-copilot-v2/` (the suffix denotes the local package/integration revision only).
- The active package uses the 15-action contract from the supplied frontend-kit export, 18 canonical use cases, 18 deterministic fixtures, a 56-record carried-forward discovery baseline, and separate contract, handler, simulation, browser and live test layers.
- Both inactive snapshots and earlier run reports are stored under [archive/](archive/README.md). Only the registered active package is used for current Copilot tests. New reports are written to its own `reports/` directory.

The live reasoning suite uses the recreated Worker and real model but supplies synthetic action results; it never executes host handlers or Cloudflare side effects. Production live evaluation is explicitly gated, requires health/protocol preflight, and is capped at 60 chat requests. Newly generated Falcos remain staging/isolated-only by default.

Every new export includes a `discovery/` folder. Complete the dedicated Discovery Agent stage and obtain human scope approval before implementation. The discovery catalog records supported, proposed and unsupported user goals with evidence and capability gaps; the canonical `use-cases.json` is populated after implementation mapping. See the selected Worker package's README and the root `USE_CASE_DISCOVERY_AGENT.md`. Live tests are never run automatically.

## Browser suite prerequisites

Host-specific browser E2E tests live in each Worker package's `tests/browser/` directory. Install the host project's development dependencies and the Playwright Chromium binary before executing them:

```bash
npm ci
npx playwright install chromium
node falco-qa/cli.mjs browser --worker falco-studio-copilot
```

If Playwright or Chromium is unavailable, the runner records tests as skipped. A fully skipped suite is reported as `SKIPPED` and exits non-zero; it is never counted as a passing browser suite. Browser fixtures mock `/chat` and Cloudflare APIs by default; no model/provider or production Cloudflare requests are permitted.

## Alternative qualification assertions (Factory 1.12.34)

The imported Live AI suite and canonical QA package support `paramsAnyOf` for 2–8 exact, action-schema-validated parameter objects. Response assertions can use additive `anyOf` groups: all checks inside a branch must pass and one branch must pass. Existing `params`, action sequence/status checks, mandatory reply assertions and safety requirements remain strict. Failed exact matches retain value-free per-alternative field diagnostics (missing, unexpected, mismatched and type-mismatched field names only). See [the authoring guide](../docs/qa/ALTERNATIVE_ASSERTIONS.md).
