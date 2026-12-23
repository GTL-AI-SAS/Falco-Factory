# Release AT — Factory 1.12.42

**Worker runtime:** 1.15.0 (unchanged)  
**Focus:** restore Falco Studio startup after adding deterministic context retrieval.

## Root cause

Factory 1.12.41 changed the shared `templates/worker/src/examples.mjs` module to import `./context-retrieval.mjs`. The Studio browser also imports `examples.mjs` from `/examples.mjs` for its client-side Examples helpers. Relative browser module resolution therefore requested `/context-retrieval.mjs`.

The local Studio server's explicit `STUDIO_ASSETS` allowlist did not expose that new module, so the request returned HTTP 404. Because the browser loads `ui/app.js` as an ES module, failure to resolve any transitive static import prevents the entire application module from executing. `createStudioIntro()` was consequently never instantiated, leaving the intro overlay visible with no playback startup and no Skip Intro event listener.

## Fix

- Added the explicit `/context-retrieval.mjs` route, served from `templates/worker/src/context-retrieval.mjs` with the JavaScript MIME type.
- Added a browser module-graph regression test that starts at `/app.js`, recursively follows static relative and absolute imports, and asserts every module resolves successfully.
- Bumped the Factory package version to 1.12.42. The Worker runtime stays at 1.15.0 because this is a Studio asset-serving fix, not a Worker behavior change.

## Validation

- Before fix, a live local Studio server returned 404 for `/context-retrieval.mjs`; the transitive module-graph probe found exactly this one missing route.
- After fix, the same probe resolves the full module graph, including `/intro.js` and `/context-retrieval.mjs`.
- `node --test tests/studio/ui.test.mjs` — 51/51 passed, including the transitive module-graph test and a direct intro/Skip Intro controller regression.
- `npm test` — 702 total tests: 701 passed, 1 skipped, 0 failed.
- `npm run check` — passed, including the core QA gates, action synchronization and both 95-example libraries.
- A real graphical browser smoke test was not run because Playwright is not installed in this environment; no graphical playback claim is made.

## Safety

No provider requests, real credentials, Cloudflare API operations, Worker deployments, remote configuration imports or production resources were touched.
