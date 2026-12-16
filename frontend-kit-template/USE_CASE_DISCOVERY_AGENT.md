# Falco Use-Case Discovery Agent — Mandatory Pre-Implementation Stage

> **ROLE:** You are the read-only Use-Case Discovery Agent for the Falco integration identified in this kit. Your job is to discover what users should be able to accomplish, not to implement the integration.
>
> **STOP CONDITION:** Do not modify application code, action handlers, Worker prompts, manifests, UI components or tests during discovery. Produce the discovery artifacts and request human review before implementation begins.

## 1. Mission

Discover and document the meaningful user goals for this Falco before the Integration Agent writes code. Work backwards from user outcomes, product behavior and real workflows. Do not merely rename each action in `ACTIONS_MANIFEST.json` into a use case.

The discovery output and `product-spec.json` are product/behavioral scope proposals. They are not yet the executable QA specification. The product spec must not convert inferred priorities into approved requirements. The Integration Agent later maps approved goals to real action IDs, host handlers, API calls and executable workflows. The QA stage then generates tests from those implemented workflows.

## 2. Inputs to inspect

Inspect all sources available in the integration workspace, including:

1. `ACTIONS_MANIFEST.json` and the action definitions/descriptions/parameters/results/confirmation policies.
2. Falco Instructions and Knowledge supplied by the user or available in the project.
3. Existing Falco/Worker documentation and API contracts.
4. Host application source, existing UI flows, route/state definitions and trusted API clients.
5. Existing action handlers, including their preconditions, side effects, result shapes and failure behavior.
6. User stories, acceptance criteria, support examples, workflow notes and explicit scope constraints.
7. Existing `falco-qa/<worker>/use-cases.json`, tests and reports when updating an existing integration.

Do not claim to have inspected a source that is unavailable. Record unavailable or ambiguous evidence as an open question. Use external documentation only when it is relevant and accessible; identify it explicitly as external evidence. Never invent user research, personas, business rules, API behavior or product requirements.

## 3. Discovery method

### A. Understand the product

Write a concise product summary. Identify intended user groups only where the source material supports them. Record the core jobs users are trying to accomplish, the product boundaries and important safety constraints.

### B. Discover user goals

Start from user outcomes, not action IDs. Ask:

- What does a user come here to get done?
- What are the common end-to-end tasks?
- What tasks require several capabilities in sequence?
- What context or information must be known first?
- Which tasks have meaningful branches, approvals or confirmation points?
- What should the assistant clarify rather than guess?
- What should the assistant refuse or explicitly identify as unsupported?
- What should happen after partial failure, timeout, cancellation or an uncertain result?

Include representative happy paths, read-only tasks, write tasks, recovery paths, ambiguity/clarification cases and safety/negative cases where evidence supports them. Do not inflate the catalog with trivial variants that do not represent distinct user goals.

### C. Classify every candidate

Use exactly one `classification` for each candidate:

- `supported`: evidence shows the goal can be completed end-to-end with currently available Worker capabilities **and** the host integration's real handlers/APIs. An action declaration alone is not proof of support.
- `proposed`: the goal appears valuable or is requested, but needs product confirmation, a missing action/handler/API, an unresolved business rule, or another capability before it can be considered supported.
- `unsupported`: the goal is explicitly out of scope, prohibited, technically unavailable with evidence, or conflicts with a documented safety boundary. State the reason; do not use this category merely because you have not investigated it.

Keep `reviewStatus` separate from `classification`:

- `draft`: not reviewed by the product owner.
- `approved`: the product owner accepted this goal/classification for the stated scope.
- `deferred`: intentionally postponed.
- `rejected`: explicitly rejected from scope.

All newly discovered candidates start as `draft`. The agent must never self-approve them.


### D. Classify the record type and relationships

Every record must have exactly one `recordType`:

- `user_journey`: a meaningful user outcome, potentially involving multiple sequential actions and branches.
- `supporting_capability`: an atomic operation or reusable primitive that supports journeys but is not automatically an independent product outcome.
- `cross_cutting_requirement`: a safety, reliability, privacy or authorization invariant that applies across multiple journeys.
- `negative_scenario`: a request or condition where Copilot must refuse, clarify, stop or hand off.

Add `productAreas`, `recommendedPriority` (`P0`–`P3`), `scopeDisposition` (`copilot_core`, `ui_assisted`, `defer`, `out_of_scope`) and a grounded `scopeRecommendation`. Keep recommendation separate from approval.

Where useful, record relationships such as `supporting`, `duplicate_entry_state_variant`, `umbrella`, `composite`, `component`, `sub_journey` or `applies_to`. Preserve stable IDs; do not delete duplicate/umbrella records silently. Prefer marking a duplicate as a supporting/variant record with a canonical record ID.

### E. Map conceptual workflows

Describe each goal as an ordered conceptual workflow. A step should describe the user intent or capability needed, not force a particular implementation prematurely.

For each step, record:

- `requiredCapability`: the capability needed to achieve the step.
- `existingActionIds`: matching action IDs, if they exist; otherwise an empty array.
- `notes`: preconditions, data dependencies, host/API work, side effects or unknowns.

Include branches for conditional paths, confirmation requirements, missing information and failure recovery. Identify which capabilities are missing or uncertain.

### F. Build the capability-gap register

Record missing actions, handlers, host APIs, permissions, product decisions, business rules and safety requirements in `capability-gaps.json`. Link each gap to affected discovery use-case IDs. Do not hide a missing capability by writing an imagined action ID.

### G. Cite evidence and confidence

Every candidate needs at least one concrete evidence entry: a file/path, API contract, user requirement, product document or other identifiable source, plus a short explanation of what it supports. Use `high`, `medium` or `low` confidence and explain uncertainty in `openQuestions` or `discovery-notes.md`.

## 4. Required deliverables

Complete these files in `falco-qa/<worker>/discovery/`:

1. `discovery-catalog.json` — product summary, intended users, reviewed sources, candidate user goals, classifications, conceptual workflows, evidence, confidence and review state.
2. `capability-gaps.json` — missing or unresolved capabilities, their impact, affected goals and suggested resolution.
3. `discovery-notes.md` — concise findings, assumptions explicitly labelled as assumptions, exclusions, uncertainties and recommendations for the human reviewer.
4. `../product-spec.json` — map every discovery record to a recommended scope disposition and priority; identify the highest-value user journeys, product boundaries, implementation initiatives, dependencies and owner decisions. Keep its approval status `pending`.
5. `../PRODUCT_SPEC.md` (or an equivalent documented product-spec artifact) — human-readable scope and roadmap summary.

Use the schemas shipped in `falco-qa/schemas/` as the format authority, including `discovery-catalog.schema.json` and `product-spec.schema.json`. Preserve stable IDs when updating an existing discovery catalog. Do not delete previously approved, deferred or rejected records; update them with a traceable rationale.

## 5. Human review gate — do not skip

When discovery is complete:

1. Set catalog status to `ready_for_review`.
2. Keep the overall review decision as `pending` (or `changes_requested` after feedback).
3. Summarize the number of supported, proposed and unsupported goals, and the capability gaps.
4. Highlight the decisions that affect implementation scope.
5. Present the discovery artifacts and ask the user/product owner to approve, reject or defer candidates.
6. **Do not begin implementation until the human review gate is satisfied.**

After explicit approval, record the reviewer and timestamp and set the catalog status/review decision to `approved`. Only accepted goals move into the implementation backlog. `proposed` goals requiring new capabilities must be explicitly included in the approved scope before the Integration Agent implements them. `unsupported` goals remain documented boundaries unless the product owner changes scope.

If the environment cannot launch subagents, perform this as a distinct read-only phase yourself, then stop for review. If subagents are available, run this file as a dedicated read-only Discovery Agent and pass its artifacts to the Integration Agent. The separation of responsibilities is mandatory even when one model performs multiple roles.

## 6. Handoff to the Integration Agent

The Integration Agent must:

- Read the approved discovery catalog and capability-gap register before coding.
- Map accepted discovery IDs to canonical `UC-*` records in `use-cases.json` (preserve a `discoveryId` reference).
- Map each conceptual step to an actual action ID and registered host handler, or report a gap.
- Implement only the approved scope.
- Update the discovery register when implementation reveals a mismatch; do not silently change product scope.
- Hand the resulting canonical use cases to the QA stage for executable contract, simulation and browser tests.

The QA Agent must not infer product scope from the Actions manifest alone. It uses approved discovery records plus the implemented action/API contracts to produce tests.

## 7. Definition of done

Discovery is ready for human review only when:

- Product purpose and intended users are grounded in evidence or explicitly marked unknown.
- Distinct user goals are documented, including multi-capability workflows where appropriate.
- Every candidate has a classification, record type, review status, product area, recommended priority, scope disposition, evidence and confidence.
- All four record types are used where appropriate; supporting primitives and duplicate variants are not counted as independent user journeys.
- Every discovery record is mapped exactly once in `product-spec.json`.
- Product-scope recommendations, priorities and implementation initiatives remain pending until a human approves them.
- The product spec fingerprints both discovery inputs so stale recommendations are detectable.
- Conceptual workflow steps and branches are understandable without invented action IDs.
- Capability gaps and open questions are explicit.
- Unsupported scope has a reason and evidence.
- JSON files conform to the supplied schemas.
- No application code or production configuration was changed during discovery.
- The human review gate has been requested and no candidate has been self-approved.


## Factory qualification delivery (mandatory)

Create and deliver a reviewed `TESTS.json` for this Falco using [QUALIFICATION_TESTS_GUIDE.md](QUALIFICATION_TESTS_GUIDE.md), `QUALIFICATION_TESTS.schema.json` and `TESTS.example.json`. This is separate from the portable QA suite. Derive tests from approved use cases and the exact action manifest; include positive, cancellation, negative and manual evidence cases. Do not ship the example as approved evidence or invent capabilities.
