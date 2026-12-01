# Upgrade to Falco Factory v1.10.2

1. Close Falco Studio.
2. Back up the repository, especially `.generated/`, `.falco-operations/`, and your local Wrangler configuration.
3. Extract the v1.10.2 patch ZIP directly into the repository root (the folder containing `package.json`) and allow the included source files to be replaced.
4. No dependency reinstall is required; the package dependency set is unchanged.
5. Restart Studio using `main.cmd` or `Falco Studio.exe`.

On first launch, all optional right-side panels start collapsed. Open the ones you want; Falco remembers each choice on this computer. The Create Assistant Preview has been removed. In Manage, select a Worker and open **Cloudflare Worker** to inspect its current Cloudflare deployment and health details. Use **Refresh** to re-run the read-only checks.

The Worker source runtime template is now 1.10.1. Existing deployed Workers remain untouched; Manage may offer a verified runtime upgrade for the synchronized action contract. Do not upgrade a Worker unless you want to publish that runtime update.

The inspection endpoint uses the selected Cloudflare account and connection. It reads deployment metadata, Worker settings and the `workers.dev` `/health` endpoint. Binding values and secrets are never displayed. It does not deploy or modify Cloudflare resources.

Run `npm test`. Run `npm run test:browser` where Playwright Chromium is installed.
