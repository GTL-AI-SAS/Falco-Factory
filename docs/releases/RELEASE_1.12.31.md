# Release AI — Falco Factory 1.12.31

## Bounded Windows DPAPI subprocess lifecycle and qualification timeout fix

Release AI fixes a Windows-only subprocess deadlock in the secure Live resume credential vault.

- Configure PowerShell stdin, stdout and stderr as pipes. The prior `stderr: 'ignore'` configuration produced `child.stderr === null`, but the helper attempted to call `setEncoding()` on it.
- Close stdin after sending the Base64 payload. The PowerShell script reads `[Console]::In.ReadToEnd()` and requires EOF before it can continue to DPAPI.
- Bound each DPAPI subprocess to 15 seconds and terminate the child on timeout, stream errors or excessive output.
- Drain stderr, cap stdout at 64 KiB, validate the returned Base64 and clear transient encrypted/plaintext buffers after use.
- Add cross-platform child-process lifecycle tests; retain the real current-user DPAPI round-trip test on Windows and fail-closed test on other platforms.

The existing 180-second Technical Qualification suite timeout and 600-second full local regression timeout are unchanged. This release fixes the hanging child rather than increasing watchdog thresholds.

### Upgrade notes

Factory 1.12.31 changes the Factory version and qualification artifact fingerprint. Run a fresh Technical Qualification after upgrading. Start a fresh Live AI Qualification rather than assuming a checkpoint created by 1.12.30 is portable across the runner fingerprint change. Existing saved DPAPI credentials are not rewritten by this release; they remain bound to the same Windows user profile.

### Validation boundaries

Cross-platform subprocess lifecycle tests, the complete qualification directory, runtime/provider suites and full local regression were run in the Linux build environment. The real DPAPI encryption/decryption round trip still requires a Windows run under the intended Windows user. No Worker runtime, Copilot action contract, Cloudflare account, deployed Worker, provider credential or remote resource is changed by this release.
