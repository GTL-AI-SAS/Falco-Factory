# Falco Factory v1.9.0

## Anthropic and provider-backed model selection

- Added Anthropic as a first-class LLM provider using the Claude Messages API.
- Added Anthropic support to normal chat, Client Action proposals, provider preflight, Worker secret deployment and rotation, and isolated Test Lab Previews.
- Removed Mock from the new-Worker provider selector and changed the default provider to Anthropic. Mock runtime support remains for legacy projects only.
- Replaced the AI model textboxes in Create, Manage Workers and Test Lab with dropdowns populated from provider model-list APIs.
- Added pagination and provider-specific compatibility filters for OpenAI, Gemini and Anthropic model catalogs.
- Kept API keys request-scoped for model discovery; the local backend does not persist or echo them.
- Added an optional Anthropic runtime module to the guarded upgrade/import/export paths so older local projects remain readable.

## Validation

The automated suite includes mocked model-list pagination/filtering, provider authentication error redaction, Anthropic Messages API request construction, Anthropic Client Action tool responses, and Studio model-catalog routing. Tests do not make live provider calls or deploy Cloudflare Workers.
