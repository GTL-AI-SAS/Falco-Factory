# Release AG — Falco Factory 1.12.29

## Secure saved Live AI configuration and one-click resume

Live AI Qualification can now optionally remember a full-run configuration and its provider credentials for seamless recovery after an interruption.

- A user explicitly opts into **Remember this run configuration** before a full qualification.
- Non-secret settings are saved in a private local profile: primary/fallback provider configuration signature, evaluator configuration, pacing, quota retry settings and the original request cap.
- Provider credentials are encrypted using Windows current-user DPAPI and stored separately from the checkpoint. They are never written to the checkpoint, report, event journal, UI response or plaintext profile.
- The Resume flow restores the saved configuration and credentials automatically. The operator still explicitly authorizes the resumed real-provider run and confirms the exact Worker name.
- Resume fails closed if the saved profile no longer matches the Worker's provider/fallback configuration, if DPAPI cannot unlock the vault, or if the secure vault is missing/corrupt.
- The original request cap is reused; consumed requests remain cumulative through the existing checkpoint accounting.
- Targeted diagnostic runs do not save a resume profile.

### Platform scope

The secure credential vault currently uses Windows current-user DPAPI. On other platforms, the feature fails closed rather than writing plaintext credentials. Existing process-environment credentials remain usable without opting into persistence.

### Upgrade notes

Factory 1.12.29 changes the Factory version/fingerprint. Run Technical Qualification and start a fresh Live AI Qualification after upgrading. The new secure profile is created only when the operator explicitly opts in on a fresh full run. Existing 1.12.28 checkpoints do not gain credentials retroactively.

No Cloudflare Worker is deployed or modified by this feature.
