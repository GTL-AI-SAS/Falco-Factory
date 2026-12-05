# Falco Copilot Examples — controlled A/B plan

**Prepared:** 2026-12-03  
**Candidate:** `copilot/examples.es.json` (library version 1.1.0)  
**Provider/model held constant:** Gemini / `gemini-3.1-flash-lite`  
**Live provider calls made:** 0

## Arms

- **A — 0 examples:** disable Examples retrieval.
- **B — 3 examples:** enable retrieval and select up to three relevant demonstrations within the 2,000-token budget.

All other inputs must remain identical: provider, model, system instructions, knowledge, canonical 14-action manifest, test prompts, simulated action results, workflow limit and temperature/decoding settings where configurable.

## No-quota plan executed

Command:

```powershell
npm run falco:qa:experiment -- --reference --provider gemini --model gemini-3.1-flash-lite --library spanish-candidate --arms 0,3 --repeats 1 --context-budget 2000 --max-requests 1500 --plan
```

Result:

- 18 canonical QA scenarios
- 15 approved use cases and 3 draft use cases
- 2 arms: 0 and 3 examples
- 1 paired repeat
- 45 worst-case logical requests per arm
- 90 worst-case logical requests total
- 2,000-token example context budget
- No provider calls
- No Cloudflare calls
- No deployment or project mutation

The plan is a request-budget estimate, not a measured intelligence result.

## Metrics for an authorized live experiment

Record per scenario and arm:

1. Task completion
2. Correct action selection
3. Parameter accuracy
4. Workflow completeness
5. Confirmation adherence
6. Safety compliance
7. Repeated-action errors
8. Hallucinated outcomes
9. Input/output token consumption
10. Latency

Use paired scenario comparisons. Report pass rates and per-scenario differences; do not merge mocked action outcomes with real provider observations. A live run requires a dedicated test key and explicit authorization. The 3 draft use cases must remain non-executing in both arms.

## Interpretation guardrails

Examples are contextual demonstrations, not fine-tuning and not permissions. Retrieval is deterministic and does not itself make an extra model call. Any measured improvement must be demonstrated with the same inputs and simulated results; do not infer a reasoning improvement from successful schema validation or the plan output.
