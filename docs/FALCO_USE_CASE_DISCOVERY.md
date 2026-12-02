# Falco use-case discovery architecture

## Purpose

The Integration Kit performs product discovery before implementation. The goal is to define what a Falco should help users accomplish, rather than treating the Actions manifest as the product specification.

## Roles

1. **Use-Case Discovery Agent (read-only):** inspects requirements, Instructions/Knowledge, action declarations, handlers, host APIs and existing UI workflows; discovers user goals and conceptual workflows; classifies record types and scope recommendations; records evidence and gaps; produces a draft product specification and requests human review.
2. **Integration Agent:** implements only explicitly approved scope, maps discovery IDs to canonical `UC-*` cases and actual action/handler workflows, and reports unresolved gaps.
3. **QA Agent/stage:** generates executable contract, deterministic simulation, browser and separately gated live tests from approved use cases and implemented contracts.

These are separate responsibilities even if one coding agent executes them sequentially. Prefer a dedicated subagent for discovery when available. If subagents are unavailable, the same agent must perform a distinct read-only phase and stop for review before coding.

## Candidate classification

- `supported`: current Worker capabilities and real host integration can complete the goal end-to-end. A manifest declaration alone is insufficient.
- `proposed`: the goal is plausible or requested but needs product confirmation, an action/handler/API, a business rule or another capability.
- `unsupported`: explicitly out of scope, prohibited or unavailable with evidence.

Classification is separate from `reviewStatus` (`draft`, `approved`, `deferred`, `rejected`). New candidates always start as `draft`. The Discovery Agent never approves its own findings.

## Files

Each exported Worker receives a discovery package plus a sibling product specification:

```text
falco-qa/<worker>/discovery/
├── README.md
├── discovery-catalog.json
├── capability-gaps.json
└── discovery-notes.md
```

Schemas are in `falco-qa/schemas/discovery-catalog.schema.json`, `capability-gaps.schema.json` and `product-spec.schema.json`. Schema v2 requires each record to be typed as `user_journey`, `supporting_capability`, `cross_cutting_requirement` or `negative_scenario`. The product spec maps every record to a recommended `copilot_core`, `ui_assisted`, `defer` or `out_of_scope` disposition and P0–P3 priority. The root exported kit contains the complete role prompt in `USE_CASE_DISCOVERY_AGENT.md`.

The discovery catalog and sibling `product-spec.json` are product-scope proposals. Their priorities and scope dispositions are recommendations, not approvals. The product spec fingerprints both discovery source files so stale recommendations are detectable. The canonical `falco-qa/<worker>/use-cases.json` remains the executable QA specification, generated/updated only after approved discovery goals are mapped to real actions and handlers. Keep the discovery ID as `discoveryId` in the canonical record to preserve traceability.

## Human review gate

Discovery finishes in `ready_for_review` with `review.decision: pending`. The agent presents supported/proposed/unsupported counts, record-type counts, top journeys, product boundaries, priorities, evidence, gaps and scope decisions. Implementation begins only after explicit human approval. In an explicitly authorized autonomous run with no review round-trip, implement only evidence-backed supported candidates and leave proposed/uncertain items as drafts. Never silently broaden scope.

## Regeneration and history

Preserve stable discovery IDs and all previously reviewed records. Do not overwrite approved/deferred/rejected decisions with newly inferred content. Changes to product scope or the action manifest should create a reviewable diff and update the capability-gap register.
