# Release BA — Falco Studio becomes Samy Studio (1.13.0)

Samy Studio is the new name of Falco Studio / Falco Factory. It creates two families of assistants: **Falcos** and **Foxes**.

## New name and identity

- New Samy Studio mark: a falcon and a fox interlocked as an S, in the existing mint, white and near-black palette.
- Falcos keep their emblem, now with a blue ring. Foxes have their own emblem in the same style, in orange.
- New 6.6-second opening film in Full HD at 60 fps. It can be skipped, and is not played when the system asks for reduced motion.
- Every logo and the film can be rebuilt from `assets/brand/source/`. See [the brand guide](../../assets/brand/README.md).

## Renamed

| Before | Now |
|---|---|
| `Falco Studio.exe` | `Samy Studio.exe` (built by `main.cmd` on first launch) |
| `bin/falco.mjs`, `bin/falco-ui.mjs` | `bin/samy.mjs`, `bin/samy-ui.mjs` |
| `falco-qa/` | `samy-qa/`, also inside newly exported Integration Kits |
| `npm run falco:*` | `npm run samy:*` |
| `GTL_AI_Falco_Factory_v*.zip` | `GTL_AI_Samy_Studio_v*.zip` |

## Kept on purpose

These names are part of deployed Workers, saved projects or saved credentials. Renaming them would disconnect existing work.

- `FALCO_*` Worker variables and bindings, `falco_*` telemetry events and `X-Falco-*` headers.
- `.falco-*` project files, `.falco-connections.json`, `.falco-operations/` and `~/.falco-factory/` (Wrangler bindings and log tokens).
- `falco_configuration/`, `copilot/` and the deployed `falco-studio-copilot`, which is itself a Falco. Its Knowledge still says “Falco Studio”.
- Client files named `falco-client.js` and `falco-widget.*`, which existing websites already use.
- Historical release notes and archives.

## Create: Falco or Fox

Create has one new choice. It sets the Worker-name prefix to `falco-` or `fox-`; everything else is identical. Foxes can be generated, deployed and opened in Manage.

- Other GTL AI software also deploys `fox-*` Workers, so they can appear in the Worker list. Samy Studio refuses to delete a Fox that it has not loaded and verified.
- The Worker runtime is unchanged (1.16.2). Its base prompt introduces the assistant as Falco, so give a Fox its own name in Instructions.
- The Copilot’s Instructions and Knowledge describe Falcos only.
