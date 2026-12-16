# Release AJ — Falco Factory 1.12.32

## Live AI qualification reliability and checkpoint-resume fixes

Release AJ addresses the three recurring Live AI Qualification problems reported against 1.12.31: inference timeouts that were too short for local model runs, a resume control that incorrectly required a saved DPAPI credential profile, and immediate interruption on a transient provider outage.

### Provider budgets and pacing

- Local Live AI Qualification now allows **30 seconds** for the primary provider, **15 seconds** for each fallback attempt and **90 seconds** for the complete provider chain.
- The local Worker chat request watchdog is **95 seconds**, leaving room for the 90-second provider chain plus local orchestration overhead.
- The fallback delay runs before the fallback provider timeout begins; it no longer consumes inference time.
- Default scenario cooldown is **5 seconds** (previously 60), and default conversational-turn delay is **1 second** (previously 3).
- The local evaluator gets a 30-second request budget when invoked by Live AI Qualification.
- These extended budgets are passed only to the isolated local qualification Worker. Deployed Worker production defaults remain 12 seconds primary / 5 seconds fallback / 27 seconds total.

### Transient provider recovery

- `provider_timeout`, `provider_upstream_unavailable` and `provider_unavailable` receive up to two bounded retries, with 1.5-second and 4-second waits.
- HTTP 429 continues to use the provider's explicit `Retry-After`; no guessed quota retry is introduced.
- Authentication, invalid-request, exhausted-quota and other non-transient errors are not retried.
- Every real provider HTTP attempt, including retries and fallback calls, consumes the existing explicit request cap.
- Sanitized provider diagnostics now retain allowlisted transport codes (for example `ECONNRESET`, `EAI_AGAIN`, `UND_ERR_CONNECT_TIMEOUT`) to distinguish network transport failures from upstream HTTP responses.

### Checkpoint resume UX

- A valid interrupted checkpoint can be resumed even if the optional DPAPI credential vault is absent or was never saved.
- When credentials are not available in the secure vault or Studio's configured process environment, the operator can re-enter the same provider credentials.
- The resume checkbox now explains why it is unavailable after a normally completed run: there are no pending scenarios to resume. A new qualification run or selected-scenario diagnostic run is the correct action.
- A pinned compatibility manifest preserves interrupted 1.12.31 checkpoints, provided the generated Worker, Copilot behavior, suite and provider configuration remain compatible.

### Validation

- `npm run check` passes: 656 core tests (655 pass, 0 fail, 1 platform-gated Windows DPAPI skip), Copilot validate 18/18, contract 7/7, handler 18/18, simulation 18/18, and both 90-example libraries validated.
- Browser E2E was not run because Playwright is not installed in this environment. Actual Windows DPAPI and real-provider Live AI runs remain for the target Windows machine.
- No real-provider benchmark, remote Worker deployment, Cloudflare account mutation or production promotion was performed during this implementation.

### Upgrade and rollback

Extract the 1.12.32 archive into a fresh sibling directory and retain 1.12.31 for rollback. Follow `INSTALL.md` for migration. Existing local projects and credential vaults remain in their existing private locations. If an interrupted 1.12.31 checkpoint is compatible, Studio can offer it for resume; if any pinned semantic or project fingerprint differs, the checkpoint fails closed and a fresh run is required.

The Worker runtime source remains **1.14.0** and the Copilot action protocol remains **v3** with the canonical 14 actions. This release changes the local Live QA harness, not the deployed Worker runtime timeout defaults.
