# Upgrade to Falco Factory v1.9.1

This is a local Factory/Studio update. It does not deploy, rename, delete or otherwise modify existing Cloudflare Workers.

## Install

1. Close Falco Studio.
2. Back up the existing Falco Factory folder.
3. Extract the v1.9.1 patch into the repository root, alongside `package.json`, allowing the included files to be replaced.
4. Run `npm ci` only if dependencies are missing or the lockfile changed in your installation; otherwise the existing dependencies remain sufficient.
5. Start Studio using the existing `main.cmd` or `Falco Studio.exe` launcher.

## What changes

- The default **Load generic example** now loads Example Workspace with four API action definitions.
- **Use API actions example** applies the same generic action manifest to the Create or Manage editor.
- The frontend kit includes `integration/api-actions.example.js`; adapt its fixed methods to the host application's trusted API client. Never pass API keys or arbitrary URLs to the model or browser action manifest.
- Test Lab now demonstrates GET, POST, PATCH and DELETE-style archive requests against session-local fictional records. End any older active Test Lab session and start a fresh one to load the new manifest.
- Model lookup has explicit loading/success/failure feedback and an audible cue when Studio sounds are enabled.

## Existing projects

Existing project names, provider settings, model IDs, credentials, local project files and deployed Workers remain unchanged. The generic starter affects only a new example load or when the user explicitly chooses **Use API actions example**. Existing older vertical-specific local project files are not automatically deleted; they remain user-owned data and can be archived or removed manually if no longer needed.

## Validation

Run `npm test`. Optional browser checks:

```powershell
npm run test:browser
npm run test:lab-browser
npm run test:api-actions-browser
```

Browser checks require Playwright and a locally installed Chromium/Edge executable. They use mocked provider/Cloudflare adapters and do not deploy real resources.
