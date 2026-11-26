# Level format v2 (`wst-level`)

A level is one JSON document that holds everything: terrain, factions, placed units and buildings, named places, the level's own designs, limits, weather, victory rules, mission triggers and dialogue text. It is the format the level editor reads and writes (see `EDITOR_PLAN.md`) and the format the server loads for campaigns (`server/src/campaign.ts`, `server/src/levelMatch.ts`; `campaigns/README.md` describes the folder). The older v1 map files are no longer read.

The code lives in `packages/engine/src/level/`:

| File | What |
|---|---|
| `types.ts` | `LevelDoc` and its parts |
| `parse.ts` | `parseLevel(json)`: untrusted JSON to a canonical `LevelDoc`, with `warnings` and `errors`; `LEVEL_CAPS` |
| `serialise.ts` | `serialiseLevel(doc)`: the only writer |
| `build.ts` | `createLevelMatch(doc, options)`: a `Simulation` with exact placement |
| `migrate.ts` | `migrateV1(json)`: the older map format to a document (one-off; `scripts/migrate-levels.mjs`) |

## Principles

- **Fully explicit.** Terrain is always rows; every vent, field, unit and building is listed. Building a level draws **no random numbers** (the simulation's own random stream is untouched: the first draw after the build is the first draw of `new Rng(seed)`), so a level never changes when the map generator does. "Generate from a layout and seed" is an editor action that fills the document.
- **Untrusted.** A level may one day come from another player. `parseLevel` never throws: a bad part is dropped with a warning, a level that cannot be played (not a level file, bad terrain, no player) is refused with an error. Every list, string and number has a cap (below).
- **Canonical.** A document returned by `parseLevel` has every field filled in. `parseLevel(JSON.parse(serialiseLevel(doc))).doc` equals `doc`, and serialising it again gives identical text.
- **Coordinates** are whole tiles from the top-left corner of the map. For a building (x, y) is its top-left tile; for a unit, the tile it stands on; for a region, its top-left tile with `w`, `h` in tiles.

## Writing the file

`serialiseLevel` writes keys in the fixed order of the tables below, with two-space indent, **one terrain row per line**, and a trailing newline. Colours are written as numbers (`0xRRGGBB`, so `0x4ea1ff` is `5153279`); the parser also accepts `"#4ea1ff"`.

## Document

| Field | Type | Default | Meaning |
|---|---|---|---|
| `format` | `"wst-level"` | required | Must be exactly this |
| `version` | `2` | required | Newer versions are refused |
| `seed` | integer 0 to 2147483647 | `24301` (`0x5eed`) | Seeds the weather and the simulation's random stream. Not used to build the level |
| `meta` | object | | `name` (up to 60 characters, default `Untitled level`); `description` (up to 300, optional: static text on the campaign menu); `briefing`: `title` (up to 80, default the name), `story[]` (the briefing script: typed out before the mission; inline `[wait 2s]`, `[wait 400ms]`, `[play sound.tag]`, `[[` for a literal bracket; tags are never shown; see `engine/src/level/briefingScript.ts`), `objectives[]`, `tips[]` (each up to 40 lines of up to 1000 characters), `image` (optional, added without a version change: an image file name, letters, digits, `_` and `-` then `.png`, `.jpg`, `.jpeg` or `.webp`, up to 64 characters, in the campaign's `images/` folder; a bad value is dropped with a warning; written after `tips`, and left out when absent so existing files are unchanged) |
| `terrain` | object | required | `width`, `height`, `rows` (below) |
| `features` | array | `[]` | up to 2048 |
| `factions` | array | required | up to 9 (slots 0 to 8); exactly one `player` |
| `objects` | array | `[]` | up to 4096, fields and units together |
| `regions` / `markers` / `paths` | arrays | `[]` | up to 128 / 256 / 64 |
| `classes` | array | `[]` | up to 64 |
| `limits` | object | absent: no limit | The player's part limits |
| `unitCap` | number | absent: the game's limit | Most units the player may own (see "unitCap") |
| `climate` | object | absent: natural sky | Weather limits, time of day, light range, opening sky |
| `fog` | boolean | `true` | Fog of war (and building only within sight) |
| `victory` | condition | `{ "type": "eliminate" }` | |
| `defeat` | condition | `{ "type": "eliminate" }` | |
| `triggers` | any JSON | `[]` | The mission: script, trigger list and objectives (see "triggers"). Kept as written by this package; read by `engine/src/mission/` |
| `strings` | object | `{}` | Dialogue text by key |

### terrain

`rows` is 24 to 192 strings of 24 to 192 characters each, all the same length, in the `Terrain.encode()` alphabet: `0` open ground, `1` to `9` rock of that height, `a` to `i` liquid of depth 1 to 9 (1 to 2 shallow water, 3 to 5 deep water, 6 to 8 lava, 9 void; see `liquidKind`). Any other character refuses the level. `width` and `height` are written for readers; on reading, the rows decide. Nothing is forced open: the author is responsible for room around bases (the editor will offer a check).

### features

`{ "kind": "vent" | "shack" | "tank" | "hall" | "ruin", "x", "y" }`. `hall` and `ruin` are 2 by 2 tiles, the rest 1 by 1; the whole footprint must be on the map and, at build time, on open ground (otherwise it is skipped and reported). Solid scenery blocks its tiles, so later buildings cannot overlap it.

### factions

| Field | Default | Meaning |
|---|---|---|
| `slot` | required | The level's own id for the faction, unique, 0 to 8. **Slot 0 is the built-in neutral faction** (it is always present as an owner; wanderers and neutral buildings belong to it) and must be `kind: "neutral"`. Any other slot may also be `kind: "neutral"` (see "Neutral factions") |
| `name` | `Faction N` | up to 24 characters |
| `colour` | a palette colour by slot | `0xRRGGBB`; the level decides, the client uses it |
| `kind` | `scripted` | `player` (exactly one), `bot` (computer opponent), `scripted` (no AI; moved only by triggers), `neutral` (slot 0 always; slots 1 to 8 as many as the level wants) |
| `team` | `0` | 0 = no team; factions sharing a team above 0 are allied |
| `matter` | `0` | Starting matter, put in the faction's silos as far as they have room (up to 1,000,000) |
| `start` | `{ "type": "none" }` | `drop` (the starter pod lands at a tile), `base` (the starter base, its centre on a tile), or `none` (only what is placed). `drop` and `base` carry `x`, `y` |
| `bot` | `{ skill: 2, pace: 1 }` | `kind: "bot"` only: `skill` 0 to 5 (`BOT_SKILLS`: Patsy to Insane), `pace` 0.25 to 8 (more is gentler), optional `home` tile |

#### Neutral factions

A faction with `kind: "neutral"` is for things that belong to nobody's war: hostile wildlife, friendly civilians, ruins with a garrison. Slot 0 is the built-in one and behaves exactly as it always did; slots 1 to 8 may be neutral too (added without a version change, like `meta.briefing.image`). Several can exist, each with its own name, colour, classes (`classes[].owners`) and placed objects.

- **Fields.** `name`, `colour`, `team`, `matter` as for any faction. `start` is always `none` (a `drop` or `base` start is dropped with a warning), and there are no `bot` settings. Exactly one `player` is still required, and a neutral faction is never the player.
- **Owner id.** The same as for other factions (the server gives slot n the next free id; slot 0 is owner 0). A neutral faction above slot 0 keeps its own owner id, so its units and buildings, silos and matter, `F_` constant, `give`, `count`, `immune`, `setOwner` and `Destroyed` work as for any faction. `matter` is put into the silos of a neutral faction at slot 1 to 8 as far as it has any; slot 0's `matter` is ignored as before.
- **Computer opponents** (`bot` factions) ignore neutral factions entirely: they are not enemies to plan against, scout for or attack (a neutral faction on a bot's own team counts as nothing special; it is not an ally the AI looks after either). A neutral faction runs no AI of its own: its units follow only their class programs and the mission script.
- **Victory and defeat.** Neutral factions never count for the `eliminate` rule: the player does not have to destroy them, and their units never keep an opponent "alive". A level that wants something to happen when they are gone says so with a script (`count(F_..., ANY, ANY) == 0`, `Destroyed`).
- **Hostility is what it always is.** Units attack what their program and the alliance rules say: anyone not on their team (a unit is allied to itself and to every faction with the same `team` above 0; team 0 is allied with nobody else). A neutral class with an aggressive program or a weapon turret therefore fires on the player and on opponents, and on other neutral factions, unless they share a team. Put a neutral faction on the player's team (`team` equal to the player's) and its units are friendly to the player and share the player's fog of war and vision.
- **Colour.** From `colour`, like every faction.
- **Older builds** (before this change) read a neutral faction at slot 1 to 8 as "only slot 0 can be neutral" and drop it with a warning, and the classes and objects that referred to it are dropped with warnings; they do not refuse the file. Levels that use only slot 0 are unchanged and write the same bytes.

A `base` start's `(x, y)` is where the starter base's clear patch (tile 8, 9 of its top-left layout) lands; the whole layout must fit on open ground. The player's `drop` or `base`, and every `drop`, are applied by the caller of the build (`pendingStarts`), not by `createLevelMatch`.

### objects

Resource field: `{ "type": "field", "x", "y", "amount" }` (amount 1 to 65535, default 3000).

Unit or building: `{ "type": "unit", "owner", "class", "x", "y", "hp", "energy", "site"?, "cargo"?, "name"? }`.

- `owner` is a faction slot (0 for neutral).
- `class` is the name of one of the level's own classes owned by that faction, or of a starter class (`STARTER_CLASSES`, the Wasp, or the neutral Wanderer). Whether it is a unit or a building is the class's business.
- `hp` is percent of maximum hit points (1 to 100, default 100); `energy` percent of capacity (0 to 100, default 100). Both are ignored for a site.
- `site: true` places a building as an unfinished construction site with nothing invested.
- `cargo` is matter in the cargo bay (capped at the bay's size); ignored if the class has none.
- `name` identifies the object for scripts and victory conditions: letters, digits and underscore, starting with a letter, up to 32 characters, unique across the level (ignoring case). A repeated or invalid name is dropped with a warning and the object kept.

### regions, markers, paths

Named things for scripts. Names follow the same rule as object names and are unique within their own list (ignoring case). Regions are `{ name, x, y, w, h }` (clamped to the map), markers `{ name, x, y }`, paths `{ name, points: [{x, y}, ...] }` (1 to 256 points; points off the map are dropped).

### classes

Designs that belong to the level: `{ name, parts[], program, owners[], playerMay, required, lock }`.

- `name`: 1 to 24 characters, unique in the level and not the name of a starter, drone or neutral class.
- `parts`: 1 to 32 known part ids (checked against the parts catalogue; whether the combination is a valid design is checked when it is built, and a bad one is skipped and reported).
- `program`: the stored flow program as in a design file (up to 32000 characters; empty for none). A program that does not compile is dropped at build and reported.
- `owners`: faction slots that have this class (it is defined once for each).
- `playerMay`, `required`: only meaningful when the player is an owner; otherwise stored as `false`. `playerMay`: the player may produce it; `required`: it is always available in this level.
- `lock`: `none`, `design`, `script` or `both`: what the player may not change.

Every class is defined with `origin: level` (a flag on the class and in the class list the client gets, with `lock`, `required` and `playerMay`), and what that means is enforced by the server whatever the client sends:

- It is never part of the player's saved designs: the client leaves it out of the design file, loading a saved set never matches, replaces or retires it (a saved class with the same name is listed as not available in this mission), and a campaign match does not autosave designs at all (until the design stores of M3c).
- `lock` `script` or `both`: `setProgram` for the class is refused (the program is still sent to the player, who may read it). `design` or `both`: the class cannot be retired and the player cannot define a class of the same name (parts are fixed per class, so editing means replacing). `required` also forbids retiring and replacing it.
- `playerMay: false`: producing or placing the class is refused for the player (the mission and computer factions still can).
- A class owned by an enemy, neutral or scripted faction is announced to everyone by shape only; its program is never sent to the player.
- A level class is exempt from `limits`, so a story unit may use parts the player may not.

### limits

`{ "chassis"?: [part ids], "modules"?: [part ids], "starters"?: [starter class names] }`: what the player may use. The whole section absent means no limit; a list left out means no limit on that. Unknown ids are dropped with a warning. Enforced for the player (the owner of the `player` faction) from the moment the player's starter classes exist:

- `BlueprintRegistry.define` refuses a design with a chassis not in `chassis` or any other part not in `modules` ("... is not available in this mission"); a list left out means no limit on that kind. Every route goes through it (the Designer, a restored session, an upload). Built-in content (starter classes) and level classes are exempt; other factions are never limited.
- `starters` lists the starter classes (and the Wasp drone) the player begins with. The others are still defined (a drop or base start needs the whole set) but are retired, and cannot be brought back. Absent: all starters.
- Bringing back a retired class whose parts are forbidden is refused.
- The welcome carries `partLimits` (`chassis`, `modules`) so the Designer offers only allowed parts; a saved class that uses a forbidden part is listed as "not available in this mission" when designs are loaded, not as an error.

### climate

As in v1 (`campaigns/README.md`): `skies[]` (`dry`, `clear`, `rain`, `storm`, `heat`, `heatwave`, `dust`, `mist`), `spellSeconds` (10 to 1800), `windMin` / `windMax` / `solarMin` / `solarMax` (0 to 100; a reversed pair is swapped). Any part may be left out.

Time of day, light and the opening sky (all optional; the client works them out from the seed and the tick, so they travel with the welcome data and use no random numbers):

| Field | Range | Meaning |
|---|---|---|
| `dayStart` | whole seconds 0 to 119 | Where in the 120 s day cycle the level opens (0 sunrise, 42 midday, 84 to 119 night). Default 0 |
| `dayFixed` | boolean | `true` stops the cycle at `dayStart` (a level held at night or dusk). Default `false` |
| `lightMin` / `lightMax` | 0 to 100 | The light at full dark and at full sun, for what units see by and the look of the map (a reversed pair is swapped). Default 0 and 100. Solar panels still follow the sun itself, limited by `solarMin` / `solarMax` |
| `startSky` | a sky name as in `skies` | The weather of the first spell (the first `spellSeconds`, from the first tick); the normal spells follow |

### unitCap

Top level, optional whole number 1 up to the game's own limit (256): the most units the player may own (buildings and drones do not count). A value at or above the limit is dropped. Production past it is refused with "Unit cap (n) reached".

### victory and defeat

| `type` | Extra fields | Meaning |
|---|---|---|
| `eliminate` | | Victory: destroy every enemy. Defeat: lose everything |
| `survive` | `seconds` (1 to 86400) | Last that long |
| `destroy-named` | `names[]` of objects | Victory or defeat when those objects are destroyed. Unknown names are dropped |
| `reach-region` | `region` | A player unit reaches that region |
| `script` | | Decided by triggers only |

A condition that refers to something that does not exist, or has no usable fields, becomes `eliminate` with a warning.

### triggers

Plain JSON, at most about 262144 characters of JSON and 32 levels deep (anything else, or a value that is not plain JSON, is dropped with a warning and becomes `[]`). The level package keeps it as written; the mission runtime (`engine/src/mission/`) reads it in this form, tolerantly (anything else, such as the old `[]`, means no mission):

```json
{
  "script": "on(Start, () => {\n  objective(O_HARVEST, SHOWN);\n});\n...",
  "triggers": [{ "name": "intro", "enabled": true, "once": true }],
  "objectives": [{ "key": "harvest", "text": "Harvest matter", "state": "hidden" }]
}
```

- `script`: one program in the flow text form (up to 65536 characters): `let` variables (mission state) and `on(Event, { settings }, () => { ... })` handlers, compiled against the mission host (`MISSION_HOST`), which shares no event, call or constant with unit programs. A script that does not compile is reported (`MissionDirector.problems`) and the level plays with no triggers.
- `triggers`: up to 64 entries, one per handler of the script **in order** (the Nth `on(...)` is the Nth entry). `name`: letters, digits, underscore, up to 32, unique ignoring case (`T_<NAME>` is its constant). `enabled` (default true): armed at the start. `once` (default false): disarms itself the moment it fires; `enable(T_X)` arms it again.
- `objectives`: up to 32 entries: `key` (as a trigger name; `O_<KEY>`), `text` (up to 200 characters) and the `state` at the start: `hidden`, `shown` (default), `done` or `failed`.

**Constants.** Every named thing is a constant of the script: a region `R_`, marker `MK_`, path `P_`, named object `U_`, faction `F_`, trigger `T_`, class `C_`, string `S_` and objective `O_`, followed by the name in capitals with each run of characters other than letters and digits turned into one underscore (region `North_Gate` is `R_NORTH_GATE`, class `Laser Turret` is `C_LASER_TURRET`). Names that give the same constant are a clash: the first keeps it, the later ones get none and a problem is reported. Values: the index in the level's own list (regions, markers, paths, strings, triggers and objectives in file order, named objects in the order they appear in `objects`), a faction is its slot, a class its place in the class table (the level's classes first, then the starter, drone and neutral classes). The script also has `HIDDEN SHOWN DONE FAILED ON OFF ALL ANY MATTER UNITS MOVE ATTACK HARVEST STOP CHARGE DOCK REPAIR DRY RAIN STORM HEAT DUST MIST NATURAL`.

**Events** (`on(Name, { settings }, (params) => { ... })`): `Start`; `Every { ticks }`; `Timer { ids }` (from `after`); `Entered` and `Left { region, faction }` (params `unit`, `faction`; membership is checked every 5 ticks, only for regions a trigger names, at most 16; units already inside at the start do not count); `Destroyed { unit, class, faction }` (params `unit`, `faction`); `Built { class, faction }` (a construction site finished; param `faction`); `Held { faction, what, atLeast, class }` (matter in silos or unit count reaches the threshold; checked every second; fires again only after it dropped below). Settings left out mean "any".

**Calls** (all whole numbers; each has a cycle cost, and a trigger run may use at most 4096 cycles): `spawn(class, faction, marker, count)` (count up to 16; returns a list of the new units), `remove(object)`, `give(faction, matter)`, `field(marker, amount)`, `weather(sky, intensity)`; `order(object, type, marker)` (the owner's own order path), `setOwner`, `setHp`, `setEnergy`, `hold(object, on)` (every call that takes an object also takes a list and acts on each live member, returning how many it reached); `immune(faction | ALL, on)`, `immuneNow(faction)`; queries `count(faction, class, region)`, `alive`, `inRegion` (for a list: how many members), `pool(faction)`, `time()`; lists: `find(faction, class, region)` (a list of the matching units, up to 64), `newList()`, `listAdd(list, other)`, `listCount(list)`, `listAt(list, i)` (the unit at a position, as an object number), `listFree(list)` (a list is a whole number, at most 64 at a time, 64 members each; lists whose members have all died are reclaimed when the pool is full), and the unchanged `objective(O_X, state)`, `win()`, `lose()`, `enable(T_X)`, `disable(T_X)`, `after(ticks, id)`; and the blocking `wait(ticks)`, which pauses that trigger and carries on at the next statement. A call that returns a value is bound with `const x = spawn(...)`.

**More events**: `ObjectiveDone { objective, state }` (params `objective`, `state`; an objective became DONE or FAILED, by script or dev tool; raised on the step after the change, at most 16 a step; `state` -1 is either); `Produced { class, faction }` (params `unit`, `faction`; a factory finished a unit, or a construction site was finished into a building (which also raises `Built`); `unit` is a number you can give orders to at once; `spawn`, `drop` and dev spawns do not count); `Damaged { unit, class, faction }` (params `unit`, `faction`, `amount`; a hit landed; at most 4 events a step and the first 256 hits of a tick are looked at, the rest are counted in the mission log; immune factions take no hits; hits are only recorded while some trigger listens, `Simulation.trackHits`). `PlayerChoice` is not built.

**More calls** (an action's result is read with `const r = call(...)`, as for `spawn`): `drop(faction, marker)` (the faction's whole base comes in on a cargo pod whose HQ has its top-left tile at the marker, as the drop-in start does; 1, or 0 if it has a drop under way; the server tells the player's client); `explode(marker, radius, damage)` (radius 1 to 12 tiles, damage 1 to 10000, at most 64 things, whoever owns them, as hits from nobody; returns how many); `stun(object, ticks)` (1 to 6000); `breakModule(object, index)` (breaks the part at that place in the design until repaired); `repair(object)` (full hit points and every part mended; not energy); `aiOn(faction)` and `aiOff(faction)` (hold or release the computer player of a `bot` faction: the server skips its controller, what it already built keeps running its programs). Not built: `patrol` (no patrol order exists), `aiPace` and `aiAttack` (the computer player lives in the server's match and has no such control), and `terrain`, `fire`, `setModule` (not asked for yet).

**Text** (mission scripts only): text in quotes is a value here, so it can be joined (`'T_BOSS_' + n`), kept in a variable across statements and waits, and passed to calls that take text. Joined text is cut at 40 characters, and a script keeps at most 128 pieces of joined text alive at once (the oldest is dropped first, and its old value then reads as empty text). `lookup(name)` returns the number a level name stands for, written as its constant (`T_BOSS`, `R_NORTH_GATE`, `MK_GATE`, `U_CHIEF`, `F_FOES`, `C_GRUNT`, `S_INTRO`, `O_CLEAR`, or a built-in such as `RAIN`) in any case; the prefix picks one small table, so the lookup costs the same on a big level. A name that does not exist gives `NOT_FOUND` (-2, never `ANY`, so a bad name cannot act on everything). `strEq(a, b)` compares text (`==` on text is refused) and `strLen(text)` counts characters, `substr(text, start, length)` cuts a piece (0 is the first character; the length may be left out to run to the end; out-of-range values are trimmed) and `indexOf(text, part)` gives where a part first appears, or -1. Example: `enable(lookup('T_WAVE_' + n));`.

**Immunity** (`immune`, `Simulation.immune`): while on for a faction, `Simulation.damage` returns at once for anything it owns, so nothing loses hit points or modules to a hit (shots, missiles, shells, fire, lava and the void all arrive through that one call; nothing else lowers hit points). It does not cover things that remove a unit without a hit: demolishing, `remove()`, the dev commands and `setHp`. `ALL` means every faction of the level. Nothing switches it on or off but the script (and the dev tool).

**Ending the level.** `win()` and `lose()` end the match whatever the `victory` preset says (the human wins, or the opposition does). With `victory: script` the level ends only that way; with another preset the usual rule also applies.

**Scenes and cues.** A scene is a stretch of the script the player watches: `cutscene()` starts one that holds the world (`PAUSING`, the default), `cutscene(RUNNING)` one that lets it run, `endCutscene()` ends either (a scene also ends when the trigger that started it finishes, and is skipped if it runs over 3000 scene ticks). The director keeps its own **scene clock**, one count per server tick whether or not the world steps; `wait`, `say`, `camera`, `follow` and `fade` are blocking calls that wait on it, while `Every`, `Timer` and `time()` count world ticks and do not fire while a scene holds the world. `say(S_KEY)` shows the string's speaker and text and waits `clamp(30 + 0.8 * characters, 40, 450)` ticks; `camera(marker, ticks, zoom)` and `follow(object, ticks, zoom)` move the view (`zoom` is how many tiles span the shorter screen side, 0 keeps the zoom; only inside a scene); `fade(level, ticks)` goes to `level` percent black; `ping(marker)`, `highlight(region, ticks)` and `arrow(object, ticks)` mark the map and do not wait. At most 8 cues are sent per step; a blocking call whose cue is dropped returns at once, as every blocking call of a scene does while it is **skipped** (the player's Skip, or the dev tool): then the scene's cues are not sent but its world calls still run, so the world ends up as if it had been watched. Wire format: `cue { id, ticks, body }` and `missionState.scene { on, pausing, cues: [{ id, ticks, left, body }] }`; client message `skipScene`.

### strings

`{ "<key>": { "speaker": "...", "text": "..." } }`. Keys: letters, digits and underscore, starting with a letter, up to 40 characters; up to 512 entries; `speaker` up to 40 characters, `text` up to 2000.

## Caps

All are exported as `LEVEL_CAPS` in `parse.ts`; input over a cap is trimmed with a warning (a map outside 24 to 192 either way is refused).

## Building

`createLevelMatch(doc, { owners?, seed? })` returns `{ sim, doc, owners, named, pendingStarts, problems }`.

- **Owner ids.** Slot 0 is the neutral owner 0. Every other slot is the owner with the **same number** unless `owners` maps it to another id (the server will pass the ids it assigns to the players). Owner ids must be unique and above 0; a bad mapping throws.
- **Order of work** (so the result is the same every time): terrain, climate, teams, features in listed order, resource fields, the level's classes (in listed order, for each owner in listed order), the starter base of each computer or scripted faction with a `base` start (in faction order), then placed units and buildings in listed order, then starting matter.
- **Classes.** A faction's starter classes are defined when something of theirs needs one (a placed unit, or a base start, which defines the whole set). The player's whole starter set is defined by the caller's start. `setUpPlayer`, `scheduleDrop` and `adoptAi` keep a class the owner already has (by name) rather than defining a second one, so a caller may apply a start to an owner who already has a placed starter-class unit.
- **Problems** (an object that does not fit, a class that will not build, a program that does not compile) are listed in `problems`; the rest is built. Units are placed at the centre of their tile; if the tile does not fit the hull the unit is moved to the nearest one and a problem is reported.
- `fog` sets `Simulation.requirePlacementVision`; `climate` sets the weather limits; `team` sets the allies.
- Nothing is stepped: the simulation is at tick 0.

## How v1 maps onto v2

The v1 map file (`campaigns/<id>/maps/<map>.json`, see `campaigns/README.md`) describes a level the old way: a layout and seed, or drawn terrain, with a fixed human start and one standard bot. v2 writes down what that produces. Migration (`migrateV1`, package M1b) builds the level the old way once and writes out what it made. The old server put the human and the bot in random corners; a level has to say where, so the migrated levels drop the player at the top-left (HQ on tile 6, 6) and place the bot's base in the bottom-right corner.

| v1 | v2 |
|---|---|
| `name` | `meta.name` |
| `briefing.title`, `story`, `objectives`, `tips`, `image` | `meta.briefing` (same fields) |
| `map.terrain` (digits) | `terrain.rows` (same alphabet; liquids add `a` to `i`) |
| `map.layout`, `width`, `height`, `density`, `outposts`, `seed` | generated terrain written as `terrain.rows`; `seed` kept as `seed` |
| the four forced-open start areas | open ground in the rows |
| resource fields placed at load (base fields, centre patches, outposts) | `objects` of type `field` |
| neutral wanderers placed at load | `objects` owned by slot 0 (the Wanderer class) |
| steam vents and scenery placed at load | `features` |
| the human's start (drop or base in a corner) | faction `player` with a `drop` or `base` start |
| the standard bot in the opposite corner | faction `bot` (skill 2, Normal, pace 1: what the old single-player room used) with `start: none`, its base written out as placed buildings and units and `bot.home` on its HQ. (A `base` start cannot mirror the layout into another corner, so the migration lists the objects instead.) Its starting matter is the faction's `matter` (300) |
| `climate` | `climate` (unchanged) |
| `victory: { type: "eliminate" }` | `victory: { type: "eliminate" }` |
| `triggers` (reserved, not run) | `triggers` (kept as written; now the mission runtime's) |

## Example

A 24 by 24 level with a player, a scripted enemy and a named turret (the terrain rows are shortened here; a real file has all 24 rows):

```json
{
  "format": "wst-level",
  "version": 2,
  "seed": 24301,
  "meta": {
    "name": "Gatehouse",
    "briefing": { "title": "Gatehouse", "story": ["Take the gate."], "objectives": ["Destroy the turret."], "tips": [] }
  },
  "terrain": {
    "width": 24,
    "height": 24,
    "rows": [
      "000000000000000000000000",
      "000000000000000000000000",
      "...22 more rows..."
    ]
  },
  "features": [{ "kind": "vent", "x": 4, "y": 20 }],
  "factions": [
    { "slot": 1, "name": "You", "colour": 5153279, "kind": "player", "team": 0, "matter": 500, "start": { "type": "drop", "x": 5, "y": 5 } },
    { "slot": 2, "name": "Garrison", "colour": 16739163, "kind": "scripted", "team": 0, "matter": 0, "start": { "type": "none" } }
  ],
  "objects": [
    { "type": "field", "x": 8, "y": 8, "amount": 1000 },
    { "type": "unit", "owner": 2, "class": "Laser Turret", "x": 18, "y": 12, "hp": 100, "energy": 100, "name": "Gate_Turret" }
  ],
  "regions": [{ "name": "Gate", "x": 16, "y": 10, "w": 4, "h": 4 }],
  "markers": [],
  "paths": [],
  "classes": [],
  "fog": true,
  "victory": { "type": "destroy-named", "names": ["Gate_Turret"] },
  "defeat": { "type": "eliminate" },
  "triggers": [],
  "strings": {}
}
```
