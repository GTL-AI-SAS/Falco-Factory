# Falco Factory 1.12.25 — Release AC

Hybrid semantic qualification and the reusable frontend TESTS.json authoring standard.

## Independent semantic evaluator

Live AI qualification checks the exact action sequence, parameters, status, confirmation rules and required literal identifiers first. If those checks pass and a supported natural-language assertion is unresolved, an optional independent Gemini request evaluates only that language requirement. No request is made when local checks already pass or a deterministic hard check fails.

- Studio enables the option by default for a Gemini primary (explicit Live AI authorization remains mandatory). Select an evaluator Gemini model and reuse the primary Gemini key or supply a dedicated Gemini key. Non-Gemini primaries require a dedicated Gemini key. CLI runs without evaluator configuration retain the local-only behavior.
- The independent request contains the synthetic scenario prompt, final reply, unresolved criteria and verified action IDs/statuses. It has no Falco history, knowledge, action tools or full action payloads. The judge returns structured JSON with per-criterion verdicts and quoted reply evidence. Temperature 0, maximum output 512 tokens, 12-second request deadline, bounded input/response. No second judge attempt for the same scenario.
- Explicitly contradictory language recognized by local checks is a hard failure. A judge cannot override exact checks. Unavailable, invalid, uncertain, quota-limited or blocked evaluations remain inconclusive and cannot pass qualification.
- Requests share the existing cap, serial scheduler, cancellation and quota handling. Judge cooldowns are conservative and shared by provider; distinct keys may still share project quota. Counters and verdicts are separately visible in the complete retained journal and scenario ledger. Checkpoints bind the evaluator model, credential mode and rubric version (not key values).

## Authoring tests for any Falco

Every newly exported frontend kit contains `QUALIFICATION_TESTS_GUIDE.md`, `QUALIFICATION_TESTS.schema.json` and `TESTS.example.json`. The integration-agent instructions and checklist require a reviewed `TESTS.json` derived from the approved use cases and actual action manifest. The example is illustrative, never automatic approval evidence.

`replyIncludes` remains strict for literal requirements. Existing `replyAssertions` support cancellation and no-side-effect language. New optional `replyCriteria` lets test authors describe business-specific answer meaning and optional sufficient local phrases. If no phrase matches (or none is specified), the criterion requires semantic evaluation. All checks must pass. The local matcher and judge are not proof of actual operations; action safety checks and manual evidence remain required.

## Upgrade and verification

Install in a fresh sibling directory, keep existing project/connection/evidence backups and run `npm ci`. Copy local project data according to INSTALL.md, not the old program files. Runtime templates, Copilot actions, Instructions, Knowledge, Examples and the existing Copilot suite are unchanged; no remote deployment is required for this feature. Reimport the existing full TESTS.json and rerun Technical Qualification because the qualification fingerprint changes. Start with selected diagnostics (including cancellation cases); inspect PASS / PASS (AI-assisted) / FAIL / INCONCLUSIVE. Only a full passing run with required manual evidence can qualify for production.

`npm run check` passed: 621 regression tests passed, zero failed, one skipped; contract 18/18, handlers 7/7, simulations 18/18, both 90-example libraries validated. Browser E2E, Windows launch and real provider verdicts require target-environment acceptance. See implementation report.
