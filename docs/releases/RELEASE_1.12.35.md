# Release AM — Falco Factory 1.12.35

## Live AI resume authorization form recovery

The 1.12.34 resume dialog hid the provider credential container when a secure Windows credential profile was available, but its generated password inputs remained `required`. Native form validation then blocked submission before the `submit` event, with Firefox reporting `Un control de formulario no válido no puede tener foco` (an invalid form control cannot be focused).

- Disable the hidden credential inputs, remove their required flag, and clear their values. Exclude disabled credentials from the outgoing payload. Do not disable form validation globally.
- Synchronize credential visibility and validation whenever resume or diagnostic scope changes. Re-enable the original required fields on fresh/diagnostic runs, and do not inherit the vault-save opt-in. An unavailable checkpoint remains disabled when scope changes.
- Keep exact Worker-name and explicit spending authorization checks. Surface native validation failures in the dialog's error area.
- Restore the verified checkpoint's pacing and evaluator settings; the vault supplies only credentials. Accept re-entered credentials if the vault is absent, subject to the same scoped credential validation. The newly authorized cumulative cap is never silently replaced by the old saved cap. Refuse an unavailable/mismatched checkpoint, missing authorization or exhausted cap before spawning the runner.
- Preserve all OR assertions, action contracts, configuration files, Worker runtime, saved data formats and strict qualification gate rules.

## Validation

- Studio and qualification regression: 211 tests, 210 passed, zero failed, one Windows-native launcher skip on Linux.
- New browser regression: actual Studio dialog HTML and authorization handlers, mock API and runner, real Chromium (system Chromium via Python Playwright); native submission, missing-key and authorization checks, mode transitions, no-vault and invalid-checkpoint flows passed. The Node Playwright version is not installed in the build environment; the packaged browser suite uses the project's existing Playwright dependency.
- Mocked local API regression: verifies resume with re-entered credentials, checkpoint and cap rejection, exact restored schedule, and no secret in arguments. No real provider requests or Cloudflare changes.
- Actual Windows DPAPI vault and Firefox were not exercised here. Existing Windows/browser acceptance remains required.

## Installation and existing checkpoint

If a 1.12.34 run is currently interrupted and the saved credential inputs are hidden, resume it before installing this update. With the existing authorization dialog open, execute the following in the browser developer console, then complete the unchanged exact Worker name and request authorization fields and submit:

```js
document.querySelectorAll('#qualificationLiveCredentialFields[hidden] input').forEach(input => {
  input.required = false;
  input.disabled = true;
});
```

This is temporary and changes the browser DOM only. It does not modify on-disk source, grant authorization, or alter qualification evidence. If the run contains completed FAIL or INCONCLUSIVE outcomes, those outcomes are retained on resume.

To install, close Studio, back up the existing Factory directory, extract this complete ZIP and overlay its contents. The existing project data, checkpoint, local connections and secure credentials are excluded from the release. All files in `falco_configuration/` are byte-identical to Release AL.

**Strict qualification compatibility:** Studio source is part of the candidate fingerprint. Installing this update changes the candidate hash; previous qualification evidence becomes stale. No compatibility alias is added for the old checkpoint. If Studio reports STALE, re-import the unchanged TESTS.json and run Technical Qualification, then a fresh Live AI run. Existing evidence remains in history. Finish a current resumable run with the temporary workaround before installing if you need to retain its progress. No Worker deployment or configuration re-upload is required.
