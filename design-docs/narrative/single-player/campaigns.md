# Campaigns

_Moved from `PLAN.md` on 2027-01-01._

## Campaigns (framework done 2026-10-24)

`campaigns/` folder (formats in `campaigns/README.md`), `mode=campaign` rooms, menus (`campaignMenu.ts`), progress in `localStorage`, level editor (`?editor`, dev builds only; the Tiled kit it replaced is gone), and campaign levels playable in Multiplayer as `Campaign/Map` (behind Options > Show alpha maps). A level is solo vs the standard bot; victory is "destroy every bot". Next, in order:

**Superseded by `EDITOR_PLAN.md` (2026-11-16)**: a built-in level editor with a v2 level format and mission scripts covers items 1 to 4 below (the Tiled kit was removed). Items 5 and 6 still stand.

1. **Trigger system** (needs a design pass first; `triggers` in map files is a reserved array, kept by the server, never sent to clients). Settle: event sources (tick, area entered, destroyed, resource held, timer), actions (spawn, message, objective, change victory rule, sound), where it runs (server `Match`, deterministic per tick, replay-safe), whether it reuses flowcode, and the in-level objective/message UI.
2. **Victory conditions beyond `eliminate`** (survive N minutes, destroy a target, reach an area).
3. **Scripted starts**: fixed corner, starting units/buildings/resources, enemy composition and bot aggressiveness per level.
4. **Placed objects** (start positions, resource fields, neutral units, buildings, named regions): done in the level editor.
5. Server-side progress/accounts (today progress is per browser and any level can be started by URL); per-campaign design restrictions. (Music, briefing image and the "campaign complete" screen were done 2026-11-17, see `campaigns/README.md`; no stats beyond the level count yet.)
6. Campaign maps in Multiplayer: a terrain preview (send `Terrain.encode()` on `GET /api/v1/campaigns` or add a preview endpoint); whether levels balanced for one human suit four players; triggers and scripted starts do not run in rooms. When campaigns go live, drop the alpha option and the dev gating on the Campaigns button (`devMode()`).

