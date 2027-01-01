# Campaigns

Single-player campaigns, read by the server at start-up (`CAMPAIGNS_DIR` overrides the folder) and re-read whenever the client asks for `GET /api/v1/campaigns`. Broken files are skipped with a `[campaign]` warning in the server log.

```
campaigns/
  <campaign-id>/            folder name is the campaign id (letters, digits, - and _)
    campaign.json
    maps/
      <map-id>.json         file name (without .json) is the map id
```

## campaign.json

| Field | Meaning |
|---|---|
| `name` | Shown in the campaign list |
| `order` | Sort position in the list (lower first; ties by name). Default 100 |
| `summary` | One line under the name in the list |
| `story` | Paragraphs shown on the campaign's own page |
| `maps` | Map ids **in play order**. Winning a level unlocks the next one in this order, unless the level's script chooses another with `next(L_<LEVEL>)` (see Branching below); a missing map file is skipped with a warning |
| `archived` | Optional. `true` keeps the campaign out of every list players see (the campaign menu and the multiplayer maps). Its levels still load, so tests and the level editor can use them. For old maps worth keeping |
| `skippable` | Optional. `true` lets the player skip a level: a Skip button on its briefing, beside it in the level list and on the screens after a loss. The next level in `maps` opens and this one is marked Skipped, not Completed. The last level has no Skip. Every level should then make sense on its own |
| `epilogue` | Optional. Up to 20 paragraphs (2000 characters each) shown on the end-of-campaign screen after the last level is won |
| `music` | Optional. A music track id (the file name the server lists at `/api/v1/music`); plays on the campaign's screens and levels. An id the server does not list is ignored |
| `levels` | Optional. `{ "<level id>": { "image": "cover.png", "music": "track.mp3", "skip": "This one teaches power." } }`: a briefing picture and music for one level (the level's music wins over the campaign's), and what the player is told they miss by skipping it (up to 200 characters, only used with `skippable`) |

**Briefing images** are plain files in `campaigns/<campaign-id>/images/` (png, jpg or webp, at most 3 MB, no sub-folders; names use letters, digits, space, `_`, `-` and `.`). The server serves them at `/api/v1/campaigns/<id>/images/<name>` and nothing outside that folder; a name that is not a plain file name is dropped when the campaign is read. They show above the briefing text and in the editor's briefing preview. A missing file just shows no picture. All of these fields can be set in the level editor's campaign pane.

## maps/<map-id>.json

Each level is one **level document** (`"format": "wst-level"`, `"version": 2`): `design-docs/level-editor/level-format.md` describes every field. In short it holds everything the level is, written out in full so it never changes when the map generator does:

| Part | Meaning |
|---|---|
| `meta` | The level `name` and its `briefing` (`title`, `story[]`, `objectives[]`, `tips[]`: the screen shown before the level) |
| `terrain` | `width`, `height` and `rows`: one string per row, `0` open ground, `1`-`9` rock height, `a`-`i` water, lava and voids. Nothing is forced open |
| `features`, `objects` | Steam vents and scenery; resource fields (`type: "field"`, tile and amount); units and buildings of any faction (`type: "unit"`, owner slot, class, tile) |
| `factions` | Slot, name, `kind` (`player`, `bot`, `scripted`, `neutral`), team, starting matter and `start` (`drop`, `base` or `none`). The player's `drop` start is where the pod lands; each `bot` faction is run by the computer AI, and its `bot.home` tile tells the AI where its base is |
| `limits` (campaign.json) | Optional part limits for every level of the campaign, same shape as a level's `limits` (see the format document); a level's own `limits` override them key by key |
| `climate` | Optional limits on the sky: `skies` (`dry`, `rain`, `storm`, `heat`, `dust`, `mist`), `spellSeconds`, `windMin` / `windMax`, `solarMin` / `solarMax`; see the format document |
| `victory` | `{ "type": "eliminate" }` is the only rule the server plays so far: the player wins when every `bot` and `scripted` faction that started with forces has none left (neutral factions never count), and loses when they have none themselves |
| `triggers` | Reserved for the mission scripts: kept as written, never sent to the client, not run yet |

Levels can also be saved from the level editor of a dev build (`npm run dev`, server started with `WST_DEV_TOOLS=1`): Save, Save as and New campaign write straight into this folder (`campaigns/<campaign>/maps/<level>.json`, added to `campaign.json`'s `maps` list when new). The editor writes the canonical form of the file (the same keys and order every time), so a level it saves may show reformatting in a diff the first time. A production server never offers this.

To change a level, edit the file: move a `field` object, or add a `unit` object of a computer or scripted faction (a `Laser Turret` for owner 2, say), and start a new match; the folder is re-read on every request, so no restart is needed. A level that does not parse is skipped with a `[campaign]` warning in the server log, and anything inside it that cannot be placed (a unit on rock, say) is reported and left out.

The files were converted from the older map format (a layout and a seed, with the opposing base made at load) by `scripts/migrate-levels.mjs`. Files in the older format are no longer read, so any hand-kept old-format file has to be converted first (`npx tsx scripts/migrate-levels.mjs`, which only touches files that are still in the old format). Levels are authored in the built-in level editor (`?editor`, dev builds only); the old Tiled kit was removed on 2026-11-17.

The levels are also offered as multiplayer maps (behind an alpha option); there only the terrain and weather of a level are used, and the room places its own bases, fields and scenery as for any map. This option is to be removed: campaign maps are for campaigns only (`design-docs/PLAN.md` item 12).

## Branching

A level's script can choose which level follows it, so a campaign need not be a straight line. `next(L_<LEVEL>)` names a level of the same campaign (`L_` plus its file name in capitals, runs of other characters as one underscore: `02-rescue` is `L_02_RESCUE`), `next(END)` finishes the campaign after this level, and `next(DEFAULT)` goes back to the order in `maps`. Call it any time before `win()`; the last call wins. For example, set the usual successor in `Start` and change it in a trigger that sees the level go badly:

```
on(Start, () => {
  next(L_03_ASSAULT);
});
on(Destroyed, { unit: U_PRISONER }, () => {
  next(L_03_RESCUE);
});
```

A level with no `next` call follows the order, and the last level in `maps` ends the campaign. Every level should be reachable: the level editor's campaign pane warns about a `next` target that is not in the campaign and about a level no script or order leads to (a heuristic: a script that calls `next` is taken to decide every ending itself; add `next(DEFAULT)` to keep the order as one of its ways on). Details are in `design-docs/level-editor/level-format.md`.

## Progress

Progress is saved in the player's browser, not on the server, by level id: the levels won, the levels that are open (the first, and every level a win led to) the levels skipped (until they are won) and whether the campaign was finished. A level no win has led to shows as "Not reached" in the campaign overview. Progress saved before branching existed (a count of levels won in order) is still read, as "the first N levels are won and the next is open", and written in the new form after the next win.
