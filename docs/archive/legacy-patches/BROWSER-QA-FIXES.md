# Browser QA fixes — December 2, 2026

This patch corrects three defects in the v2 browser test specifications. It does
not change the Studio UI, Copilot action handlers, Worker runtime, deployment,
or Cloudflare resources.

1. Intro synchronization: the browser fixtures enable `reducedMotion: 'reduce'`.
   Studio may therefore dismiss its intro automatically before Playwright can
   see `#skipIntro`. Tests now wait for the intro's hidden/ready state instead
   of attempting to click a control that is correctly hidden.
2. Sequential cancellation accounting: a two-action workflow has three model
   turns: initial proposal, navigation result, and final configure result. When
   the user cancels the second action, the cancellation is still returned to
   the model, but the configure handler must not execute. The test now asserts
   three chat turns and explicitly checks the final `cancelled` result.
3. No product behavior was weakened or bypassed; the tests continue to assert
   that the second action is not dispatched after cancellation.

Run:
  npm ci
  npx playwright install chromium
  npm run falco:qa:browser:v2
  npm run falco:qa:full

The live Gemini benchmark remains a separate, explicitly gated command.
