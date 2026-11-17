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

## maps/<map-id>.json

| Field | Meaning |
|---|---|
| `name` | Level name |
| `briefing.title` / `story[]` / `objectives[]` / `tips[]` | The screen shown before the level. Only `title` and `story` are required |
| `map` | `layout` (`standard`, `open`, `scattered`, `ridges`, `dense`, `citadel`), `width`, `height`, optional `density`, `outposts`, and `seed` (fixed, so the terrain is the same every time) |
| `map.terrain` | Instead of `layout`/`width`/`height`/`density` (`seed` and `outposts` still apply): hand-drawn terrain, an array of equal-length strings of digits (`0` open ground, `1`-`9` rock height), 24-192 each way. Written by `editor/tiled-to-level.mjs` from a Tiled map (see `editor/README.md`); the four start areas are always forced open |
| `climate` | Optional limits on the sky for this level. `skies`: the weather a spell may hold, from `dry` (or `clear`), `rain`, `storm`, `heat`, `dust`, `mist`; each spell picks one at random (fixed by the level seed), and listing a name twice makes it likelier. `spellSeconds` (10-1800, default 180): how long a spell lasts, so how often the weather changes (the day and night cycle is not affected). `windMin` / `windMax` and `solarMin` / `solarMax` (0-100): the wind and the sunlight reaching solar panels are clamped into these ranges after the weather has had its say (set `solarMax` to hold a heatwave's boost down). Any part may be left out; unknown names and bad numbers are dropped with a warning, and a reversed range is swapped. Example: `"climate": { "skies": ["dry", "dry", "rain"], "windMin": 10, "windMax": 40, "solarMax": 70 }` |
| `victory` | `{ "type": "eliminate" }`: destroy every enemy. The only type so far; winning completes the level and unlocks the next |
| `triggers` | **Reserved, not run yet.** An array of objects with a string `id`; the format is being planned (see `PLAN.md`). The server keeps them and never sends them to the client |

Progress (the furthest level reached in each campaign) is saved in the player's browser, not on the server.
