# Falco Factory 1.12.11 — Cross-platform Qualification & Studio Test Runner

## Summary

Release O fixes the Windows-specific provider test failure observed during v1.12.10 qualification, improves technical-gate failure diagnostics, and adds safe in-Studio controls for the required local and live qualification commands.

## Fixes

- Provider secret temp-file test now checks POSIX `0600` mode bits on POSIX systems and verifies the file is under the unique OS temporary directory on Windows, where Node does not expose POSIX permission bits consistently. Production secret files remain created inside a unique `mkdtemp` directory.
- Technical Qualification now includes failing TAP test names, concise assertion diagnostics, and runner errors in its structured result instead of returning only aggregate suite counts.
- New TAP diagnostic helpers redact common key/token patterns before showing failure details.

## Studio test buttons

The Manage → Production Qualification panel now includes: 

- **Run technical gate** — trusted local Qualification CLI; does not deploy.
- **Run provider diagnostics** — local provider unit suite; no live provider calls.
- **Run runtime diagnostics** — local runtime unit suite; no live provider calls.
- **Run full local regression** — all `tests/*/*.test.mjs` suites, with bounded output and a longer timeout.
- **Run live AI gate** — available only after technical PASS; requires typing the exact Worker name and confirming the bounded request cap and possible provider charges. Actions are simulated; no Cloudflare deployment occurs.

Commands are selected from a server-side allowlist. The UI cannot submit arbitrary shell commands or file paths. POST requests require the local Studio token and same-origin validation. Local test tasks run with a minimal environment; only the explicitly authorized live AI gate inherits provider credentials.

Run output is sanitized, capped, and persisted locally under `.falco-operations/qualification-runs/`. Active Qualification runs block conflicting Studio mutations. Manual acceptance remains human-operated and recorded through the existing manual evidence form.

## Validation

Validated in the Linux build environment:

- Full `npm test`: **550 tests, 549 passed, 0 failed, 1 skipped** (the existing native Windows launcher test is platform-specific).
- `npm run check`: **PASS**, including the core Copilot validation, contract, handler, simulation and EN/ES Examples checks.
- Provider tests: **47/47 PASS**.
- Qualification adapter and Studio test-runner unit tests: **11/11 PASS**.
- Studio UI tests: **38/38 PASS**; the new provider-suite API integration test executes the suite through the local Studio endpoint and verifies the returned sanitized report.
- Syntax checks: Qualification CLI, TAP diagnostics, test runner, Studio server, browser app.

Windows execution must be rechecked by the user after installing this release. The v1.12.10 46/47 report is consistent with the POSIX mode-bit assertion in the temporary secret-file test, but the exact Windows failing test should be confirmed by the new diagnostics.

## Unchanged limitations

- Cloudflare Telemetry Explorer still requires a dedicated scoped token with Workers Observability Write; Dashboard logs remain available. This is non-blocking for Qualification.
- Live AI Qualification still requires provider keys in the local Studio process environment and explicit request-cap authorization.
- No Worker deployment or Cloudflare mutation is performed by this release build.
