# Frontend agent delivery and QA

1. Configure the exported HTTPS `/chat` endpoint and confirm the exact final website origin in `ALLOWED_ORIGINS.json` and Studio’s live CORS check.
2. Run the local demo with the exported kit. Confirm a genuine reply on the final site and inspect any request ID returned for a failure.
3. Register a local handler for each enabled action. Test valid and invalid enum values, a missing handler, and a handler returning false. Expose an accessible confirmation only when the handler reports success.
4. Test opening, closing and submitting entirely by keyboard. Confirm Escape returns focus to the launcher. Test at mobile width, at 200% zoom, and with reduced motion.
5. Configure the privacy notice and policy URL for this client. If using Turnstile, supply `getTurnstileToken` when mounting the widget, reset the verification between sends, and render the widget with action `falco_chat`.
6. Record the tested URL, browser, date and outcome in your delivery. Use the export’s API contract and preserve rollback access for the site integration.


## Discovery-first use-case QA (mandatory)

7. Before implementation, run `USE_CASE_DISCOVERY_AGENT.md` as a dedicated read-only Discovery Agent stage. Prefer a subagent; if unavailable, perform the same stage separately without code changes.
8. Complete `falco-qa/<worker>/discovery/discovery-catalog.json`, `capability-gaps.json`, `discovery-notes.md` and `product-spec.json`. Discover user goals from product requirements, Instructions/Knowledge, host UI/API behavior, handlers and Actions. Do not mechanically rename actions into use cases.
9. Classify every candidate as `supported`, `proposed` or `unsupported`; type it as `user_journey`, `supporting_capability`, `cross_cutting_requirement` or `negative_scenario`; attach concrete evidence and confidence; map every record to a recommended product disposition and P0–P3 priority; keep approvals pending. A declared action alone does not prove end-to-end support. Record missing capabilities and open product questions.
10. Stop for explicit human scope review before coding. Implement only approved scope. Preserve discovery IDs and map approved goals to canonical `UC-*` cases.
11. Ensure every action is covered by an approved use case or explicitly excluded with a reason. Ensure every approved use case has executable contract and deterministic simulation tests. Every step must have a specific expectedResult, and each deterministic fixture must assert expected status/data for every step (not just generic handler success).
12. Generate host-specific Playwright E2E tests for navigation, form state, confirmation, action continuation, cancellation and error paths. Mock `/chat` and host APIs by default.
13. Keep live evaluations in the separate `tests/live/` directory and use the budgeted live client. Never include them in default `npm test`, builds or deployments. Live execution requires a staging/isolated endpoint and the dedicated interactive QA CLI gate.
14. Run `validate`, `contract`, `simulate` and `browser` explicitly; record their reports. Document any live suite as unconfigured rather than pretending it was run.


## Factory qualification delivery (mandatory)

Create and deliver a reviewed `TESTS.json` for this Falco using [QUALIFICATION_TESTS_GUIDE.md](QUALIFICATION_TESTS_GUIDE.md), `QUALIFICATION_TESTS.schema.json` and `TESTS.example.json`. This is separate from the portable QA suite. Derive tests from approved use cases and the exact action manifest; include positive, cancellation, negative and manual evidence cases. Do not ship the example as approved evidence or invent capabilities.
