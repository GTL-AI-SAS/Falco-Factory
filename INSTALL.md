# Falco Factory v1.10.4 — Manual local project deletion

1. Close Falco Studio.
2. Back up the repository, especially `.generated/`, `.falco-operations/`, and `.falco-connections.json`.
3. Extract the v1.10.4 patch ZIP directly into the Falco Factory repository root (the folder containing `package.json`). Allow the included source files to be replaced.
4. Restart Studio with your existing launcher. No dependency reinstall is required.

The Local Projects sidebar now has a trash button for each local Falco. The confirmation dialog requires the exact Worker name. This removes only the local project copy; the Cloudflare Worker remains deployed and unchanged.
