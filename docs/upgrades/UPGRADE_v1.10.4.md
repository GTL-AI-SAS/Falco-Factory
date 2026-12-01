# Upgrade to Falco Factory v1.10.4

1. Close Falco Studio.
2. Back up the repository, especially `.generated/`, `.falco-operations/`, and `.falco-connections.json`.
3. Extract the v1.10.4 patch into the repository root (the folder containing `package.json`) and allow the included files to be replaced.
4. Restart Studio using your normal launcher. No dependency reinstall is required.

The Local Projects sidebar now provides a trash button for each local project. Deletion requires typing the exact project name. It permanently removes that project's local source and snapshots and, when no other local project shares the same Worker name, its local operation history. It never deletes or modifies the Cloudflare Worker. Read the confirmation dialog carefully before proceeding.
