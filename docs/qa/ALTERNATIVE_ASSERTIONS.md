# Alternative assertions in Falco qualification

Factory 1.12.34 / Release AL adds backward-compatible OR semantics to the qualification engines. Existing `params`, `replyIncludes`, `replyAssertions`, and `replyCriteria` retain their previous behavior.

## 1. Exact action-parameter alternatives: `paramsAnyOf`

Use `paramsAnyOf` on a live step or canonical use-case workflow step when more than one exact invocation is acceptable:

```json
{
  "actionId": "studio.connections.verify",
  "paramsAnyOf": [
    { "accountId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" },
    {
      "authProfile": "falco-fox-main",
      "accountId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    }
  ],
  "confirm": false,
  "result": { "status": "success" }
}
```

Rules:

- Define exactly one of `params` or `paramsAnyOf` on a step.
- `paramsAnyOf` must contain 2–8 unique alternatives.
- Every alternative is validated against the registered action schema at import/package validation time.
- Matching is exact object equality. Additional, missing, or differently valued parameters do not match.
- Action ID, confirmation behavior, simulated result status, step order, and all other mandatory assertions remain unchanged.
- The runner reports the matched alternative as a one-based index and the total alternative count. It does not expose parameter values in that match summary.

Legacy `params` is still an exact single alternative; no existing suite needs migration.

## 2. Response assertion groups: scenario `anyOf`

A live `TESTS.json` case can declare multiple acceptable response forms:

```json
{
  "replyIncludes": [],
  "anyOf": [
    { "replyIncludes": ["Create"] },
    {
      "replyCriteria": [
        {
          "id": "create-workspace-open",
          "expectation": "Confirms that the Create workspace is open.",
          "localPhrases": ["creation workspace is open", "workspace de creación está abierto"]
        }
      ]
    }
  ]
}
```

Semantics:

- Assertions inside one branch are ANDed.
- Branches are ORed; at least one complete branch must pass.
- Supported branch assertions are `replyIncludes` and local-phrase `replyCriteria`.
- Existing top-level `replyIncludes`, `replyCriteria`, and `replyAssertions` remain mandatory in addition to `anyOf`.
- Safety assertions such as `cancellation` and `no_side_effects` must remain top-level mandatory assertions; they cannot be placed inside an OR branch to make them optional.

The canonical QA `liveEvaluation.anyOf` form supports `replyMustMatch` and optional `replyMustNotMatch` regex groups with the same AND-within / OR-between semantics. Existing `replyMustMatch` and `replyMustNotMatch` remain mandatory.

## 3. What OR does not relax

OR does not allow arbitrary extra parameters, skip required workflow steps, change action IDs, accept an unapproved action, alter confirmation requirements, permit a cancelled operation to continue, or weaken common safety assertions. It only accepts alternatives explicitly authored and validated in the suite.

## 4. Diagnostics

For `paramsAnyOf`, sanitized action traces include:

```json
{
  "parameterMatch": {
    "matched": true,
    "mode": "any_of",
    "alternatives": 2,
    "matchedAlternative": 2
  }
}
```

When no action-parameter alternative matches, the failed trace also includes a value-free `mismatch.alternatives` summary. Each alternative reports only field names in `missingFields`, `unexpectedFields`, `mismatchedFields` and `typeMismatches`; it never records expected or actual values. For example:

```json
{
  "parameterMatch": {
    "matched": false,
    "mode": "any_of",
    "alternatives": 2,
    "mismatch": {
      "alternatives": [
        {"alternative": 1, "missingFields": [], "unexpectedFields": ["authProfile"], "mismatchedFields": ["accountId"], "typeMismatches": []},
        {"alternative": 2, "missingFields": [], "unexpectedFields": [], "mismatchedFields": ["authProfile", "accountId"], "typeMismatches": []}
      ]
    }
  }
}
```

The Live AI scenario detail and event timeline display these field-level differences. Account IDs, profile names, credentials and parameter values remain redacted. For scenario-level response groups, a passing scenario event includes `anyOfMatch` with the selected one-based alternative and total alternatives. If no branch passes, the stable failure code is `any_of_assertion_unmatched`.

## 5. Updated remote Worker-load case

`UC-REMOTE-WORKER-LOAD-FLOW` now accepts exactly two registered `studio.connections.verify` invocations: account ID only, or the same account ID plus the selected `authProfile`. The action contract itself is unchanged. The rest of the five-step workflow and all status/safety assertions remain strict.
