# Use-case discovery — __WORKER__

This directory is the pre-implementation product discovery record for this Falco. It is separate from the executable QA use cases in `../use-cases.json`.

## Required files

- `discovery-catalog.json`: candidate user goals classified as `supported`, `proposed` or `unsupported`, with evidence, conceptual workflows, confidence and human review state.
- `capability-gaps.json`: missing actions, handlers, host APIs, business rules, permissions, safety decisions or product decisions.
- `discovery-notes.md`: findings, assumptions, limitations, open questions and a concise handoff to the Integration Agent.

## Run the dedicated discovery role

The root of the exported kit contains `USE_CASE_DISCOVERY_AGENT.md`. Give that complete file to a dedicated read-only subagent before implementation. If subagents are unavailable, the integrating agent must perform a separate discovery-only pass, make no code changes, write these artifacts, and stop for human review.

The discovery role must inspect the product requirements, Instructions, Knowledge, Actions manifest, handler/API contracts, host application and existing QA package. The Actions manifest is evidence of declared capabilities, not a substitute for product discovery. It must discover user goals and combine capabilities into conceptual workflows.

All newly discovered candidates start with `reviewStatus: "draft"`. The discovery agent cannot approve its own scope. The human reviewer must explicitly approve, reject or defer candidates before implementation starts.

## Classification

- `supported`: verified end-to-end with existing Worker capability and host integration.
- `proposed`: valuable/requested but requires product confirmation or missing capability.
- `unsupported`: explicitly out of scope, prohibited or unavailable with evidence.

Classification and review status are different. For example, a `supported` candidate can still be `draft` until reviewed.

## After discovery approval

The Integration Agent maps accepted discovery IDs to canonical `UC-*` entries in `../use-cases.json`, adds a `discoveryId`, maps conceptual steps to actual action IDs and handlers, and implements only the approved scope. The QA stage then creates executable contract, deterministic simulation and browser tests. Do not turn conceptual steps into fake action IDs.

Schemas: `../../schemas/discovery-catalog.schema.json` and `../../schemas/capability-gaps.schema.json`.


## Product specification

After completing the discovery catalog and capability-gap register, create/update the sibling `../product-spec.json`. Map every discovery record exactly once, classify its record type, recommend `copilot_core`, `ui_assisted`, `defer` or `out_of_scope`, assign a P0–P3 priority, and group implementation work into initiatives. Keep every decision `recommended` until the product owner explicitly accepts it. The product spec must fingerprint the discovery catalog and capability-gap register so stale recommendations are detected.
