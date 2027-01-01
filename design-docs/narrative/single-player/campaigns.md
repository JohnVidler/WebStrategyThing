# Campaign framework

`campaigns/` folder (formats in `campaigns/README.md`), `mode=campaign` rooms, menus (`campaignMenu.ts`), progress in `localStorage`. Live for players since 2026-11-17. Triggers, victory rules, scripted starts and placed objects are part of the [level format](../../level-editor/level-format.md).

## Decisions (John, 2027-01-01)

- **Build scripts are the source of campaign levels**: `scripts/build-storyline-levels.mjs` and `scripts/tutorial/m<n>.mjs`. The level editor is for trying out layouts and play-testing. The plan to rebuild the storyline in the editor is dropped.
  - Running a build script overwrites editor changes to its levels. The storyline script keeps the terrain, scenery, fields, wanderers and enemy bases of its three original levels and rewrites the rest; `scripts/build-tutorial.mjs` writes each tutorial file whole.
- **Campaign maps are for campaigns only**, not Multiplayer: mission scripts do not run there and the levels are balanced for one player. If a layout proves popular, copy it to a multiplayer map of its own and add start locations.

## Open

- Remove the "Show alpha maps" option and the code that lists campaign maps in Multiplayer ([PLAN.md](../../PLAN.md), open work 12).
- Progress and accounts on the server: today progress is per browser, and any level can be started by URL.
- Stats at the end of a campaign beyond the level count.
