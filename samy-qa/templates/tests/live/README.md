# Live model evaluations — explicitly gated

The integration agent may add executable `.test.mjs` files here. Tests must import `callFalcoChat` or `callFalcoWorkflow` from `../../../lib/live-client.mjs`; do not call `fetch` directly. `callFalcoWorkflow` can evaluate sequential model decisions using synthetic client results without executing host handlers or changing Cloudflare. The helper enforces the CLI authorization flag, staging endpoint and shared request budget.

Live evaluations must be read-only by default. Any action that can write, deploy, delete or otherwise create side effects requires a separate explicit authorization and an isolated test environment. Never use production targets for destructive tests. No live test may be imported or executed by the normal contract, simulation, browser or project test commands.
