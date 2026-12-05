# Falco Studio Copilot — fresh manual acceptance record

**Run:** Post-confirmation-fix / Spanish Examples candidate  
**Date opened:** 2026-12-03  
**Starting state:** **0/24**  
**Rule:** Automated tests do not count as manual acceptance. No item is marked complete without an observed result in the actual Studio application.

## A. Worker identity, deployment and UI integration

- [ ] **1. Correct project identity.** Verify the local project and intended Worker are exactly `falco-studio-copilot`. No separate `-v2` Worker.
- [ ] **2. Correct Cloudflare target.** Verify the selected connection and exact Cloudflare account.
- [ ] **3. Configuration files.** Verify Actions, Knowledge and Instructions. Confirm the Knowledge identity is corrected.
- [ ] **4. Action contract parity.** Verify all 14 IDs, parameters, enums, confirmation flags and result fields match.
- [ ] **5. Deployment.** Test the guarded deployment workflow and record the actual operation result.
- [ ] **6. Worker health.** Verify HTTP 200, `status: "ok"`, runtime 1.12.0 and action protocol 3.
- [ ] **7. Copilot entry point.** Verify the sidebar entry is visible and the widget opens correctly.
- [ ] **8. Proxy and browser security.** Verify browser requests use authenticated same-origin `/api/copilot/chat`; no secrets or local tokens are exposed to the public Worker.
- [ ] **9. Spanish interaction.** Verify welcome message, placeholders, confirmation labels and responses are Spanish-first.

## B. Registered Studio actions and workflow behavior

- [ ] **10. Navigation.** Test Create, Manage and Connections navigation.
- [ ] **11. Connections.** Test connection listing and verification, including correct account selection.
- [ ] **12. Local project inspection.** Verify listing and inspection of local projects.
- [ ] **13. Remote Worker discovery and inspection.** Verify inventory, health and safe binding summaries.
- [ ] **14. Remote Worker load.** Test local linking without modifying Cloudflare.
- [ ] **15. Create form configuration.** Verify Create form prefill without generating or deploying.
- [ ] **16. Generate/deploy/update.** Test the three modes independently, including their confirmation and scope boundaries.
- [ ] **17. Local deletion.** Test deletion of a disposable local project without removing its remote Worker.
- [ ] **18. Test Lab.** Test isolated Preview creation, confirmation, usage disclosure and cleanup handling.

## C. Release A–C behavior and QA

- [ ] **19. Sequential action continuation.** Verify one action at a time, maximum five steps, correct result propagation and duplicate-action protection.
- [ ] **20. Cancellation, errors and unknown outcomes.** Verify cancellation and failures stop the workflow without automatic write retries.
- [ ] **21. QA trace reporting.** Verify all 18 canonical scenarios and complete scenario traces.
- [ ] **22. Examples library.** Verify import, persistence, activation, retrieval settings and relevance of Spanish-language examples.

## D. Release D–E reliability and intelligence evaluation

- [ ] **23. Provider fallback.** Verify primary success, eligible failure recovery, non-eligible error handling and independent credentials.
- [ ] **24. Controlled intelligence experiment.** Compare behavior with zero examples and retrieved examples using controlled test inputs.

**Current manual progress: 0/24.**

### Execution notes

- No production deployment was performed during this source recovery.
- The actual local `falco-studio-copilot` project was not included in the uploaded Factory archive; Examples import and persistence must be checked once that project is opened in Studio.
- The disposable `falco-test-config` deployment must be separately authorized by the user after reviewing the operation.
