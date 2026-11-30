# Upgrade to Falco Factory v1.9.0

## What's new

Falco Factory now offers three live providers for new Workers: **Anthropic, OpenAI and Gemini**. Anthropic uses the Claude Messages API. Mock is removed from the new-Worker UI and is retained internally only to keep older Mock projects readable and migratable.

The AI Model field is now a dropdown in Create, Manage Workers and Test Lab. Use **Fetch models** after entering the provider API key. Studio calls the selected provider's model-list endpoint through its local backend and shows only models compatible with Falco's text-generation path.

## Model discovery

| Provider | Catalog endpoint | Filtering | Documentation |
|---|---|---|---|
| OpenAI | `GET https://api.openai.com/v1/models` | GPT and o-series text/reasoning models; excludes embeddings, audio, image, moderation and other non-chat families | [Models API](https://platform.openai.com/docs/api-reference/models/list) |
| Gemini | `GET https://generativelanguage.googleapis.com/v1beta/models` | Models advertising `generateContent` support | [Models API](https://ai.google.dev/api/models) |
| Anthropic | `GET https://api.anthropic.com/v1/models` | Active Claude models; lifecycle filtering and pagination | [Models API](https://platform.claude.com/docs/en/api/models/list) |

The list is scoped to the API key used for the lookup. A model can be listed by a provider while a separate endpoint, feature or account policy still restricts its use; Falco's provider preflight is the final compatibility check.

## API-key handling

- The key is sent from the browser to the local Studio backend over its authenticated localhost API.
- The backend uses it only for the model-list request.
- The key is not written to project files, local storage, session manifests or the returned model catalog.
- For deployment, the key is uploaded as the provider-specific Cloudflare Worker secret (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or `GEMINI_API_KEY`).
- Test Lab uses its dedicated key path and never retrieves production secrets.

## Existing projects

Existing OpenAI, Gemini and Mock projects retain their saved provider/model settings. The Anthropic runtime module is treated as optional when loading older projects and is included by the guarded runtime-upgrade path. No Cloudflare Worker is changed simply by updating the Factory files.

To move an old Mock project to a live provider:

1. Open **Manage Workers** and load the existing project.
2. Under **Provider & cost controls**, choose Anthropic, OpenAI or Gemini.
3. Enter that provider's API key and click **Fetch models**.
4. Select an available model.
5. Save settings and deploy after reviewing the provider preflight and deployment confirmation.

The old Mock option may appear as a disabled legacy value only while viewing a project that already uses it. It cannot be selected for a new Worker.

## Validation

Run:

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run falco:doctor
```

Model-catalog tests use mocked provider responses; they do not call real provider APIs. No Cloudflare deployment is performed by the local test suite.
