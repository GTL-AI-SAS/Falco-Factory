# Falco Factory v1.10.1 — Storage sounds and token context meter

- Adds distinct synthesized threshold cues when shared storage crosses 80% and 100%.
- Adds separate token cues at 80% and 100% of the selected model's maximum input limit. Cues use provider-calculated counts, not arbitrary fixed token thresholds.
- Replaces the old bytes-divided-by-four warning bands with a live, script-aware estimate and automatic provider token-count refresh after 1.5 seconds of editing inactivity; manual refresh remains available.
- Adds a graphical token composition bar for instructions, knowledge and actions, plus a model-input meter when provider metadata exposes the model's maximum input limit.
- Uses OpenAI Responses input-token counting, Anthropic Messages count_tokens, and Gemini countTokens. Provider keys are request-scoped, not stored or logged.
- Fixes the Create action-manifest header alignment.

The provider-calculated count covers Falco's static system prompt and action definitions. It excludes future customer messages and chat history, which also consume the model's input limit, and generated output. Provider count endpoints are preflight estimates, not a strict guarantee of the exact generation token total. The 80% and 100% warnings therefore describe the static prompt's share of the model input limit, not the full future request. Token counts use provider count endpoints, not model-generation requests; the key is request-scoped and is not saved by this feature.
