# Falco Studio Copilot — workflow knowledge appendix

## Create workspace behavior

`studio.navigate` changes the active Studio view. Its successful result reports the selected view. `studio.create.configure` requires the Create view to already be open and fills only the local Create form fields explicitly provided by the user: Worker name and provider.

The Create form uses a fixed `falco-` prefix; the action accepts the complete Worker name and Studio fills the suffix. Supported providers are `anthropic`, `openai` and `gemini`.

Changing provider clears an existing API key because keys are provider-specific. Model options may remain unavailable until the user configures the provider key locally and fetches the model list. The action never reads or returns the key.

Configuring the form does not generate files, select a Cloudflare deployment account, create a remote Worker, or deploy. Generation and deployment are separate operations with their own requirements and confirmations.

## Action continuation

Studio v1.11.0's embedded client supports sequential action/result cycles up to five steps when the deployed Worker advertises action protocol v3 from `/health`. Studio safely downgrades the request to protocol v2 when the deployed Worker is older or the health probe is unavailable. In protocol v2, actions remain single-step and the user may need to issue the next request separately.
