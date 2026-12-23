# Factory 1.12.48 / Release AZ — long workflow goals keep every step

## Problem

`UC-REMOTE-WORKER-LOAD-FLOW` failed at step 2 with `action_not_selected` on every model. Its prompt is 1,135 characters. History items are limited to 1,000 characters, so the client sends the original request as two items. The Worker used only the last item to choose which action schemas to enable. That fragment does not mention connections, so `studio.connections.verify` was not enabled and the correct proposal was rejected. Schema repair and fallback used the same restricted list and could not recover.

A second gap had the same effect in normal use. Keyword matching missed many ordinary requests: in 61 of the 83 approved Spanish examples that use actions, the correct first action was not enabled when Studio's screen context was present.

## Changes

- `templates/worker/src/context-retrieval.mjs` rejoins consecutive user history items when the earlier one is at the wire limit. Action selection, Instructions/Knowledge retrieval and Examples retrieval all use the complete goal.
- A new Studio Copilot request can use the full 16-action catalog. Explicit no-action requests, cancellations, unsuccessful results, small talk and remote-Worker deletion still receive no actions.
- After a successful step, the keyword plan is used only when it explains every completed step. Otherwise all actions not yet completed stay available.
- Falcos with their own client actions no longer depend on a list of English verbs. New requests can use every configured action, and continuations every action not yet completed. "Cancel my booking" is treated as a request; cancelling the proposed action still runs nothing.
- A greeting before a question ("Hola, ¿cuál es el horario?") no longer hides the relevant Knowledge and Instructions sections. This affects Falcos without actions too.
- Studio's appended screen context no longer influences action availability.
- The full catalog has its own budget allowance, so Instructions and Knowledge retrieval is not displaced. Estimated prompt size for the live scenarios rises from about 7,600 to 9,600 tokens on the first message.
- Exact Worker runtime 1.16.0 source is retained for upgrade and recovery recognition.
- A regression test drives every step of all 45 live scenarios through the real client history and requires the expected action to be selectable. A second test does the same for every approved Spanish example.

## Manage: the Worker list follows the loaded Falco

Loading a Falco from the sidebar, the project selector or the Copilot sets **Connection** and **Cloudflare account** to that Falco’s saved values and lists that account’s Workers. The previous account is not queried again.

## New: download Cloudflare logs

Each Worker card in Manage has **Download logs**. It pages through every log Cloudflare still holds for that Worker over the last seven days and saves one JSON file, ordered by time.

- Read-only. It works for Workers without a local project.
- A Wrangler sign-in cannot request log permission, so Studio needs one read-only API token (Workers Observability: Read) per account. It asks before the download starts, not after a refusal.
- **Set up log access** in Connections does the same in advance, and a new connection with one account offers it right after sign-in.
- Cloudflare must confirm the token for that exact account before it is stored. It is saved in `~/.falco-factory/log-tokens.json`, encrypted by Windows for the current user, never in the project. If encryption is unavailable it stays in memory until Studio closes. A token that Cloudflare later refuses is forgotten, and Studio asks for a new one.
- Telemetry Explorer uses the same token.
- Rows that Cloudflare does not attribute to the exact Worker and account stop the download.
- Recognizable credentials and sensitive header values are redacted. Conversations are not, so treat the file as customer data.
- Limits: 100,000 events, 100 MB or five minutes. A file that hits a limit is marked `"complete": false`, and Studio says so.
- Requests skipped by sampling, or made while logging was off, were never stored by Cloudflare and cannot be recovered.

## Studio Copilot configuration 1.3.0

- New action `studio.project.open` opens a local project in Manage. It refuses to discard unsaved edits.
- Studio remembers the connection verified by the Copilot for its account. Later discover, inspect and load steps use it instead of the default Wrangler profile. An explicit selection in Studio takes priority, and accounts are never switched. `authProfile` was therefore removed from those three action schemas.
- `studio.worker.inspect` returns the HTTP status and application health that were previously dropped, and can use the selected account.
- Failed reads, invalid input and rejected requests return an error with its reason. Only interrupted requests and server failures during writes remain unknown.
- Loading a Worker no longer replaces a Manage project that has unsaved edits.
- Changing the provider in Create tells the Copilot when the typed API key was cleared.
- Instructions, Knowledge and Tests were revised. The suite has 45 Live AI scenarios.

## Malformed model replies (Worker runtime 1.16.2)

`LIVE-ES-LOCAL-PROJECTS` stopped three Live AI runs. Gemini completed the reply, but it was not valid JSON. The Worker requested JSON without a schema, did not repair format errors, and did not use the fallback for them. The runner then treated the reply as a provider outage and stopped.

- Gemini receives a JSON Schema with the reply and the actions it may propose. If a model rejects it with HTTP 400, the Worker repeats the request without a schema and remembers that.
- A malformed reply, or one without text, is requested once more. If it fails again, the configured fallback is used. Proposal validation is unchanged.
- Diagnostics record what was wrong (`json_trailing_text`, `json_incomplete`, `json_missing`, `json_code_fence`, `json_syntax`), never the rejected text.
- In Live AI, an unusable completed reply counts against that scenario and the run continues. Outages, quota and credential errors still pause it.
- Exact Worker runtime 1.16.1 source is retained for upgrade and recovery recognition.
- Test prompts and pass criteria are unchanged. The schema was tested with simulated Gemini responses only.

## Qualification and Studio cleanup

- Technical, Live AI and Manual run in any order and no longer erase each other. Approval still needs all three for the same candidate.
- **Rerun failed scenarios** has a **Diagnostic only** option. Unticked, each failed scenario runs until its first failure or three passes in a row. Three passes replace its failed result. The Live AI gate passes when no failed scenario is left and the configured fallback has been proven. Every counted rerun is kept in the evidence.
- Counted reruns need a finished full run for the exact candidate and accept only scenarios that failed in it.
- Removed from Studio: Knowledge starter, Measure with provider and Compare Copilot intelligence. The live token estimate remains. The experiment command line and the engine shared with Live AI remain.
- Manual checks are now 14 short prompts with one action each, with a Copy button. They replace the eight multi-action checks and the separate Manual Showcase, which was removed. A suite no longer needs manual coverage of every action, cancellation and workflow; Live AI still does.
- The suite import shows the chosen file and explains when it is not a test suite.
- `falco_configuration/` now holds only its README and the five importable files.

## Upgrade

Existing Workers need the runtime-source upgrade and a deployment. For `falco-studio-copilot`, also import Actions, Instructions, Knowledge and Tests from `falco_configuration/` before deploying. The candidate fingerprint changes, so earlier Live AI checkpoints cannot be resumed.

## Compatibility and safety

- Factory version: **1.12.48**. Worker runtime: **1.16.2**.
- Examples are unchanged. No existing test scenario was removed and no assertion was relaxed.
- No real-provider Live AI run was executed and no Cloudflare Worker was deployed or modified for this change.
