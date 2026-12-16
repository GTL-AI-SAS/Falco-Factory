# Falco Factory 1.12.24 — Release AB

Complete Live AI qualification evidence and targeted diagnostics.

## Changes

- Retain every scenario outcome by scenario ID and repetition, independently of the 250-event activity view. The complete sanitized journal is stored in the local qualification report (20,000-event safety ceiling; overflow explicitly reported). The scenario ledger and counters remain independent of this ceiling.
- Export a schema v2 report with full retained journal, scenario ledger, cumulative counters, selection and terminal outcome. Store intermediate snapshots at scenario completion and a final report. Historical truncated reports cannot be reconstructed automatically.
- Show scenario traces on demand, cumulative statistics and the distinction between completed-with-failures, cancellation and interruption.
- Selected-scenario runs and 1–5 repetitions are available in the authorization dialog. These are diagnostic only: they cannot overwrite or satisfy the production qualification gate or its checkpoint. The full qualification still requires every mandatory check and any fallback probes.
- Recognize common Spanish compound negation in no-side-effects assertions, including the three actual responses rejected by Release AA. Operational safety and exact action checks are unchanged.
- Clarify navigation-only instructions; refresh the Spanish Examples library to 1.1.3 and English to 1.0.1. No action schema changes.
- Avoid publishing a completed job status before the active operation guard and project lock are released.

## Upgrade

Keep a backup of your existing Factory directory, local `.generated` projects, connections configuration and `.falco-operations` evidence. Install the release in a fresh sibling directory, restore the local project data using the existing installation/migration instructions, and run `npm ci`. Do not copy old program files over the new source. Use the updated Copilot Instructions and the Examples library appropriate to your language; the existing 14 Actions, Knowledge and Worker runtime templates are unchanged. Save the new local candidate and review any desired remote deployment separately. The qualification runner changed, so reimport the current full suite and rerun Technical Qualification before Live testing. A full qualification is still mandatory for production approval.

Start with selected diagnostics for LIVE-NAV-CONNECTIONS, LIVE-CANCEL-PROJECT-RUN_CURRENT, LIVE-CANCEL-DEPLOY and LIVE-CANCEL-UPDATE. Repeat selected cases 2–3 times if desired. Inspect the scenario results, then download the sanitized report. Do not treat successful selected runs as production approval.

See the implementation report for validation and limitations.
