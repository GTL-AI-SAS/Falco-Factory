# Browser E2E — v2 Studio integration

These tests launch the real Falco Studio UI and embedded Copilot widget in a temporary workspace. The `/chat` endpoint, Cloudflare connection state and Worker inventory are stubbed; the actual Studio navigation and local `createStudioCopilotHandlers` run.

Coverage includes:

- Navigate from Connections or Manage to Create, then configure.
- Configure directly from Create without redundant navigation.
- Confirm/cancel boundaries.
- v2 `business` and `model` prefill fields, both unavailable-model and already-loaded-model paths, and unresolved model/key requirements.
- Omitted account/profile parameters resolved from the selected Manage Workers context for read-only Worker discovery.
- No generation, deployment, or unrelated write requests during form-prefill workflows.

Playwright is optional. Missing Playwright or browser binaries produce an explicit skipped suite, never a pass.
