# Falco Factory v1.12.17 — Release U

## Secure credential collection for Live AI Qualification

This release removes the requirement to manually export provider API keys into the Studio process environment before running Live AI Qualification from the Studio UI. The real-model test suite and qualification semantics are unchanged.

### Studio experience

- Clicking **Run live AI gate** opens a dedicated credential and authorization dialog.
- Studio checks whether the primary provider and each configured fallback credential are already available to the local Studio process. The status endpoint returns availability booleans and binding names only; it never returns secret values.
- Missing credentials are required in password fields. If a credential is already available locally, the user may leave the field blank to reuse it or enter a one-run replacement.
- The dialog requires the exact Worker name, an explicit bounded request cap and a separate authorization checkbox before real provider requests begin.
- Existing environment credentials continue to work. Direct CLI execution still requires the appropriate provider-specific environment variables.

### Credential isolation and handling

- Credential submission uses the authenticated, same-origin Studio POST endpoint. Studio binds to loopback (`127.0.0.1`) only.
- API keys are not placed in command-line arguments, saved project configuration, browser storage, run metadata, qualification JSON, or logs.
- The live test child receives a least-privilege environment: the existing OS/runtime allowlist plus only the selected primary and configured fallback provider credentials. Unrelated Cloudflare tokens, Studio session tokens, other provider keys and arbitrary process environment variables are not inherited.
- Existing credentials are detected and reused without returning their values to the browser. Supplied credentials are cleared from request objects after preflight; UI inputs are cleared when the dialog closes.
- Captured output is redacted using the exact credential values before it is shown or persisted. The parent process clears credential values from its child-environment object after output redaction.
- Invalid or missing credentials block before the subprocess is spawned. Remote Cloudflare Worker secrets are never retrieved.

### Scope and safety

- The Live AI test suite, scenarios, expected actions, fallback qualification and request accounting are unchanged.
- No production Worker runtime, Copilot action contract, Cloudflare account, Worker secret or deployed resource was modified.
- This release does not run real provider calls during installation or validation. A user must explicitly authorize each Live AI run in Studio.

### Validation performed

| Validation | Result |
|---|---:|
| `tests/qualification/studio-test-runner.test.mjs` + `tests/studio/ui.test.mjs` | 52/52 PASS |
| `npm test` | 560 PASS, 0 FAIL, 1 SKIP |
| `npm run check` | PASS |
| Copilot contract suite | 18/18 PASS |
| Copilot handler suite | 7/7 PASS |
| Copilot simulation suite | 18/18 PASS |
| Examples validation | 90 English + 90 Spanish examples valid |
| JavaScript syntax checks | PASS |

The one skipped test is pre-existing and reported by the complete local unit suite. `npm run check` completed successfully; its use-case discovery output retains existing product-review warnings for draft use cases. This release's validation did not execute the real-model Live AI Qualification and did not run a Cloudflare deployment.

### Next step

Install v1.12.17 in a separate directory, preserve local project state, open Studio, select `falco-studio-copilot`, and run **Production Qualification → Run live AI gate**. Enter the primary and any required fallback keys in the dialog, review the request cap, type the exact Worker name and explicitly authorize the run.
