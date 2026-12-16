# Release AH — Falco Factory 1.12.30

## Windows DPAPI resume credential fix and zero-skip Technical Gate coverage

Release AH fixes the secure Live resume profile implementation introduced in 1.12.29.

- Await the Windows DPAPI child-process promise when encrypting provider credentials before writing the vault.
- Await DPAPI decryption before parsing the restored credential JSON.
- Clear transient plaintext buffers after encryption/decryption processing.
- Replace the Windows-only skipped test with an actual current-user DPAPI save/load round-trip test.
- On non-Windows platforms, retain a fail-closed test and assert that neither a credential vault nor a profile file is written.
- Verify the encrypted vault and non-secret profile JSON do not contain plaintext provider credentials.
- Preserve the Technical Gate's strict zero-skipped-tests policy; no gate threshold was relaxed.

### Upgrade notes

Factory 1.12.30 changes the Factory version/fingerprint. Run Technical Qualification and start a fresh Live AI Qualification after upgrading; do not expect a 1.12.29 checkpoint to resume across the runner fingerprint change. The 1.12.29 implementation did not await DPAPI encryption before writing the vault, so a profile created by that release may have no usable encrypted credential file. The new release cannot recreate credentials that were never successfully saved. Opt into “Remember this run configuration” on the fresh run to create a valid DPAPI vault under the same Windows user profile.

### Validation boundaries

The non-Windows fail-closed path and the complete automated test suite are validated in the build environment. The Windows-specific DPAPI round-trip test is included and will execute (not skip) on Windows; this Linux build environment cannot execute Windows DPAPI, so a Windows Technical Gate run remains required for platform acceptance. No provider inference, Cloudflare write, Worker deployment or remote mutation is performed by this release.
