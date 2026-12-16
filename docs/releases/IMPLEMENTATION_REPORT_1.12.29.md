# Implementation report — Falco Factory 1.12.29 / Release AG

## Scope

Implemented optional persistence of Live AI Qualification settings and provider credentials so a matching interrupted run can resume without re-entering API keys or reconstructing the previous configuration.

## Security design

- `falco-qa/lib/live-resume-profile.mjs` stores a non-secret settings profile and a separate encrypted credential blob.
- Windows current-user DPAPI protects the credential blob. The protection entropy is application-scoped; decryption is tied to the same Windows user profile.
- Credential values are validated against a strict binding allowlist and never returned by the credentials-status endpoint.
- The profile is scoped to the project folder and a signature of Worker/provider/fallback configuration. Configuration drift blocks automatic reuse.
- The checkpoint remains secret-free. Reports and event journals are unchanged.
- The UI checkbox is unchecked by default; persistence requires explicit opt-in. Resume still requires explicit authorization and exact Worker-name confirmation.
- The original request cap and pacing/evaluator settings are restored on resume; existing checkpoint accounting remains cumulative.

## Changed files

- `falco-qa/lib/live-resume-profile.mjs`
- `lib/studio/ui-server.mjs`
- `ui/app.js`
- `ui/index.html`
- `tests/qualification/live-resume-profile.test.mjs`
- `INSTALL.md`, `README.md`, release notes and this report
- Factory/package versions updated to 1.12.29

## Validation

- `node --check` on changed JavaScript modules: passed.
- Focused checkpoint/recovery/profile tests: 13/13 passed.
- `npm run falco:check-actions`: passed; canonical 14-action manifest unchanged.
- `npm test`: 644 passed, 0 failed, 1 skipped (645 total).
- `npm run check`: passed, including core QA, Copilot package/contract/handler/simulation gates and both English/Spanish Examples validation.

## Limitations / acceptance still required

- This environment is Linux, so the Windows DPAPI encrypt/decrypt path could not be exercised against the user's Windows Credential Manager/DPAPI environment. The non-Windows fail-closed path was tested.
- Browser E2E, Windows-native launcher acceptance, real provider calls and Cloudflare writes were not run.
- Manual acceptance on Windows must: opt into secure saving on a fresh run; verify no key appears in JSON checkpoints/reports; interrupt the run; restart Studio; click Resume; verify the form has no API-key fields and saved pacing/evaluator/cap return; verify resumed provider requests use the saved keys; change the project's provider configuration and confirm resume is blocked.

No real provider calls or remote Cloudflare mutations were performed during implementation.
