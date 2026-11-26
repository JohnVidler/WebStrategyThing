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
| `maps` | Map ids **in play order**. Levels are unlocked one after another; a missing map file is skipped with a warning |
| `music` | Optional: a track of the client's music manifest, by its **file name** (up to 80 characters, no `/` or `\`). It plays on the campaign's page, briefings, ending and levels instead of the usual choice by situation, and the usual choice returns when the player leaves the campaign. The server only checks the shape; a name the music manifest does not have changes nothing. Music files are not part of the repository |
| `image` | Optional banner for the campaign page: an image file name (below) |
| `ending` | Optional, shown after the last level is won (and from "Watch the ending" once the campaign is completed): `title` (up to 80 characters; blank shows "Campaign complete"), `story[]` (up to 12 paragraphs of up to 1000 characters; typed out like a briefing, so the `[wait]` and `[play]` tags work; blank shows a short default) and `image` (optional file name). Without an `ending` a short default screen is shown |

Unknown fields are kept when the Campaign pane saves. A bad `music`, `image` or `ending` value is dropped with a `[campaign]` warning when the server loads the campaign (the dev save refuses it with a 422 instead).

### Images

Pictures live in `campaigns/<campaign-id>/images/` and are named by **file name only**: letters, digits, `_` and `-`, then `.png`, `.jpg`, `.jpeg` or `.webp` (up to 64 characters; no folders, no other dots). They are used by `image` in `campaign.json`, `ending.image`, and `meta.briefing.image` in a level. The server serves them read-only from `GET /api/v1/campaigns/<campaign-id>/images/<file>`: only those extensions, only a regular file inside that folder (links that leave it are refused), at most 1 MB (413 beyond that), no directory listing, `Content-Type` from the extension, `X-Content-Type-Options: nosniff`, and an `ETag` so the browser re-checks it cheaply (an edited picture shows at once). The page shows each picture in a fixed 16:9 box (cropped to fit) with lazy loading, and hides it if it does not load. The image route is not behind the dev gate (the campaign list is not either); the campaign screens themselves are dev-only for now.

## maps/<map-id>.json

Each level is one **level document** (`"format": "wst-level"`, `"version": 2`): `docs/level-format.md` describes every field. In short it holds everything the level is, written out in full so it never changes when the map generator does:

| Part | Meaning |
|---|---|
| `meta` | The level `name` and its `briefing` (`title`, `story[]`, `objectives[]`, `tips[]`, optional `image`: the screen shown before the level) |
| `terrain` | `width`, `height` and `rows`: one string per row, `0` open ground, `1`-`9` rock height, `a`-`i` water, lava and voids. Nothing is forced open |
| `features`, `objects` | Steam vents and scenery; resource fields (`type: "field"`, tile and amount); units and buildings of any faction (`type: "unit"`, owner slot, class, tile) |
| `factions` | Slot, name, `kind` (`player`, `bot`, `scripted`, `neutral`; slot 0 is always the built-in neutral faction, and any other slot may be neutral too, for wildlife or civilians: no start, ignored by computer opponents and by victory), team, starting matter and `start` (`drop`, `base` or `none`). The player's `drop` start is where the pod lands; each `bot` faction is run by the computer AI, and its `bot.home` tile tells the AI where its base is |
| `climate` | Optional limits on the sky: `skies` (`dry`, `rain`, `storm`, `heat`, `dust`, `mist`), `spellSeconds`, `windMin` / `windMax`, `solarMin` / `solarMax`; see the format document |
| `victory` | `{ "type": "eliminate" }` is the only rule the server plays so far: the player wins when every `bot` and `scripted` faction that started with forces has none left (neutral factions never count), and loses when they have none themselves |
| `triggers` | Reserved for the mission scripts: kept as written, never sent to the client, not run yet |

Levels can also be saved from the level editor of a dev build (`npm run dev`, server started with `WST_DEV_TOOLS=1`): Save, Save as and New campaign write straight into this folder (`campaigns/<campaign>/maps/<level>.json`, added to `campaign.json`'s `maps` list when new). The editor writes the canonical form of the file (the same keys and order every time), so a level it saves may show reformatting in a diff the first time. A production server never offers this.

To change a level, edit the file: move a `field` object, or add a `unit` object of a computer or scripted faction (a `Laser Turret` for owner 2, say), and start a new match; the folder is re-read on every request, so no restart is needed. A level that does not parse is skipped with a `[campaign]` warning in the server log, and anything inside it that cannot be placed (a unit on rock, say) is reported and left out.

The files were converted from the older map format (a layout and a seed, with the opposing base made at load) by `scripts/migrate-levels.mjs`. Files in the older format are no longer read; an old file can be converted with `npx tsx scripts/migrate-levels.mjs`, which only touches files that are still in the old format. New levels are made in the level editor (see above); the full level file format is in `docs/level-format.md`. The Tiled kit that used to live in `editor/` has been removed.

The levels are also offered as multiplayer maps (behind an alpha option); there only the terrain and weather of a level are used, and the room places its own bases, fields and scenery as for any map.

Progress (the furthest level reached in each campaign) is saved in the player's browser, not on the server.
