# Falco Studio Copilot discovery package

**Target Worker:** `falco-studio-copilot`  
**QA package revision:** `falco-studio-copilot-v2`  
**Factory version:** `1.11.5`  
**Discovery schema:** v2  
**Review state:** ready for human/product-owner review; no discovery or product recommendation is approved

## Purpose

**Baseline note:** The 56 discovery records and most detailed evidence below are a carry-forward of the v1 discovery exercise. They are not a new stakeholder interview. Read the **V2 integration delta** at the end of `discovery-notes.md` and the updated gap descriptions before treating any action-contract evidence as current. Product/discovery approval remains pending.

This package describes the product Falco Studio Copilot should become, not merely the current registered action manifest. Capability classification (`supported`, `proposed`, `unsupported`) is separate from record type and approval status.

## Record taxonomy

| Record type | Meaning | How it is counted |
|---|---|---|
| `user_journey` | A meaningful user outcome, potentially multi-step | Primary product journey |
| `supporting_capability` | An atomic/reusable capability used by journeys | Not a standalone journey by default |
| `cross_cutting_requirement` | A safety/reliability invariant across workflows | Applied to every relevant journey |
| `negative_scenario` | A request/condition requiring refusal, clarification or stop | Safety/reasoning evaluation |

Each record also includes product area, recommended priority (`P0`–`P3`), scope disposition (`copilot_core`, `ui_assisted`, `defer`, `out_of_scope`) and a rationale. Relationship fields preserve umbrella/composite/sub-journey/duplicate variants without deleting stable IDs. Recommendations are not approvals.

## Current catalog

| Record type | Count |
|---|---:|
| User journeys | 47 |
| Supporting capabilities | 3 |
| Cross-cutting requirements | 3 |
| Negative scenarios | 3 |
| **Total records** | **56** |

Capability classification: 24 supported, 30 proposed, 2 unsupported. All new discovery records remain draft; `DISC-UC-001` and `DISC-UC-018` are deferred traceability/support records.

## Files

| File | Purpose |
|---|---|
| `discovery-catalog.json` | Evidence-backed discovery records and relationships |
| `capability-gaps.json` | 30 missing capabilities/product decisions |
| `discovery-notes.md` | Product surface inventory, source evidence, workflow/safety analysis and open decisions |
| `../product-spec.json` | Machine-readable scope recommendations, top journeys and implementation roadmap |
| `../../../docs/copilot/FALCO_STUDIO_COPILOT_PRODUCT_SPEC_v1.0.md` | Human-readable product scope and roadmap draft |

## Action contract source of truth

`copilot/actions.manifest.js` is the canonical 14-action source. `copilot/ACTIONS_MANIFEST.json` and `copilot/ACTIONS.json` are generated representations. Run `npm run falco:sync-actions` after a reviewed source change and `npm run falco:check-actions` to detect drift. Then run `node falco-qa/cli.mjs sync --worker falco-studio-copilot` to update the QA snapshot/fingerprint, and review affected use cases/fixtures.

## Validation

```bash
node falco-qa/cli.mjs validate --worker falco-studio-copilot
node falco-qa/cli.mjs product --worker falco-studio-copilot
node falco-qa/cli.mjs contract --worker falco-studio-copilot
node falco-qa/cli.mjs handler --worker falco-studio-copilot
node falco-qa/cli.mjs simulate --worker falco-studio-copilot
```

The product command prints recommendations only. It does not approve scope or implement capability gaps. Contract/simulation tests make no model calls. Live evaluations remain separately gated.

## Human review guidance

1. Review the 10 top journeys and P0/P1/P2/P3 sequencing in the product spec.
2. Decide which operations belong in Copilot versus remain UI-assisted.
3. Confirm the UI-only remote-delete and credential-entry boundaries.
4. Approve/reject/defer recommendations explicitly; do not change approval fields without a product-owner decision.
5. Only after scope approval should the Integration Agent convert selected discovery records into canonical `UC-*` cases and implementation tasks.
