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
| `meta` | object | | `name` (up to 60 characters, default `Untitled level`); `description` (up to 300, optional: static text on the campaign menu); `briefing`: `title` (up to 80, default the name), `story[]` (the briefing script: typed out before the mission; inline `[wait 2s]`, `[wait 400ms]`, `[play sound.tag]`, `[[` for a literal bracket; `[say Name portrait.png]` makes the text that follows a speaker's, shown with the portrait and name beside it (`[say Name]` takes the portrait from the speaker table, `[say]` returns to narration; an address or path as the portrait is a problem and the speaker shows without it); tags are never shown; see `engine/src/level/briefingScript.ts`), `objectives[]`, `tips[]` (each up to 40 lines of up to 1000 characters) |
| `terrain` | object | required | `width`, `height`, `rows` (below) |
| `features` | array | `[]` | up to 2048 |
| `factions` | array | required | up to 9 (slots 0 to 8); exactly one `player` |
| `objects` | array | `[]` | up to 4096, fields and units together |
| `regions` / `markers` / `paths` | arrays | `[]` | up to 128 / 256 / 64 |
| `classes` | array | `[]` | up to 64 |
| `limits` | object | absent: no limit | The player's part limits |
| `unitCap` | integer 1 to 256 | absent: the game's limit (256) | Most units the player may own at once (buildings and drones do not count). A value at the limit is stored as absent |
| `climate` | object | absent: natural sky | Weather limits, the time of day and the light range |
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
| `slot` | required | The level's own id for the faction, unique, 0 to 8. **Slot 0 is the neutral faction** (it is always present; wanderers and neutral buildings belong to it) and must be `kind: "neutral"`; no other slot may be neutral |
| `name` | `Faction N` | up to 24 characters |
| `colour` | a palette colour by slot | `0xRRGGBB`; the level decides, the client uses it |
| `kind` | `scripted` | `player` (exactly one), `bot` (computer opponent), `scripted` (no AI; moved only by triggers), `neutral` |
| `team` | `0` | 0 = no team; factions sharing a team above 0 are allied |
| `matter` | `0` | Starting matter, put in the faction's silos as far as they have room (up to 1,000,000) |
| `start` | `{ "type": "none" }` | `drop` (the starter pod lands at a tile), `base` (the starter base, its centre on a tile), or `none` (only what is placed). `drop` and `base` carry `x`, `y` |
| `bot` | `{ skill: 2, pace: 1 }` | `kind: "bot"` only: `skill` 0 to 5 (`BOT_SKILLS`: Patsy to Insane), `pace` 0.25 to 8 (more is gentler), optional `home` tile |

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
- `lock`: `none`, `design`, `script` or `both`: what the player may not change. Building defines each class once per owner with `origin: level` (so a saved set of the player's designs never matches, replaces or retires it, and it never reaches their saved designs). Only for the player's own copy it also carries `lock`, `required` and `noProduce` (`playerMay` false). The server enforces them whatever a client sends: a design lock (`design` or `both`) refuses retiring the class and defining a class of the same name; a script lock (`script` or `both`) refuses `setProgram`; a `required` class cannot be retired; a class the player may not produce cannot be queued or placed. Classes of other factions are sent to clients as shapes only (needed to draw them) and their programs only to their owner, which for these factions is nobody.

### limits

`{ "chassis"?: [part ids], "modules"?: [part ids], "starters"?: [starter class names], "counts"?: { "<part id>": max per design }, "designs"?: max }`: what the player may use. The whole section absent means no limit; a list left out means no limit on that. Unknown ids are dropped with a warning. Enforced in `BlueprintRegistry.define` (the one place every route passes through: the Designer, a saved session, an upload) for the player's owner id: a design with a part outside the lists is refused with "Not available in this mission: ...". `counts` caps how many of a part one design may carry (0 to 64; unknown parts and bad numbers are dropped with a warning), `designs` how many live designs of the player's own they may hold at once (retired ones, the starter classes and the level's own classes do not count, and redefining a name does not count twice); both are refused with "Not available in this mission: at most N ...". A campaign's `campaign.json` may carry the same `limits` object as a default; the level's own keys override it key by key. Starter, drone and neutral classes and the level's own classes are exempt. `starters`: `applyStarterLimits` (called after the player's start) retires and bars every starter or drone class not listed, so it cannot be produced, placed or brought back (what the start placed stays). `chassis` means the chassis and frame parts; `modules` every other part. The client gets `chassis` and `modules` in `welcome` (`limits`) and its Designer offers only those parts.

### climate

As in v1 (`campaigns/README.md`): `skies[]` (`dry`, `clear`, `rain`, `storm`, `heat`, `heatwave`, `dust`, `mist`; **repeat a name to make it likelier**, which is how the editor's weights are stored), `spellSeconds` (10 to 1800), `windMin` / `windMax` / `solarMin` / `solarMax` (0 to 100; a reversed pair is swapped). Any part may be left out. Written in this order, with the settings below after `solarMax`.

| Field | Default | Meaning |
|---|---|---|
| `startTime` | `0` | Seconds into the day and night cycle (0 to 119, `DAY_LENGTH` is 120 s) the level opens at: 0 sunrise, 42 midday, 84 dusk, then night until 120 |
| `dayCycle` | `true` | `false`: the cycle stands still at `startTime` for the whole level (written only when false) |
| `startSky` | the seed decides | The weather the level opens with, a name as in `skies`. It is already in place on the first tick (no slide in), holds for the first spell (`spellSeconds`), and the usual spells follow |
| `lightMin` / `lightMax` | 0 / 100 | Holds the daylight itself (what the player sees, and the sight units have by night) to a range, 0 to 100; a reversed pair is swapped. Separate from `solarMin` / `solarMax`, which only limit what solar panels receive (though panels start from the held daylight, so a level held in dusk gives them dusk) |

The game and the client compute all of this from the seed, the tick and the climate alone (`Weather.sunAt`, `Weather.dayTick`, `Weather.update`: no random numbers drawn from the simulation), so the climate that reaches the client in `welcome` (and in `settings` when a developer command changes it) gives the same sun, wind and sky on both sides.

### victory and defeat

| `type` | Extra fields | Victory | Defeat |
|---|---|---|---|
| `eliminate` | | Destroy every opposing faction (the `bot` and `scripted` ones not allied with the player) | The player loses all their units and buildings |
| `survive` | `seconds` (1 to 86400) | Still in the match after that long | A time limit: that long has passed |
| `destroy-named` | `names[]` of objects | Every named object is gone. Unknown names are dropped | Every named object is gone (something to protect) |
| `reach-region` | `region`, `hold` (optional, 1 to 3600 seconds) | A mobile unit of the player stands in the region (with `hold`: for that long without a break; the server checks about once a second) | A mobile unit of an opposing faction does (likewise) |

With a `survive` rule (either side) the objectives panel shows a countdown, "Time left m:ss" for a time limit (a defeat) and "Hold out m:ss" for a victory. The server resends the mission state once a second for it (`missionState.clock`), and a script reads the same clock with `timeLeft()`.
| `script` | | Only `win()` | Only `lose()` |

A condition that refers to something that does not exist, or has no usable fields, becomes `eliminate` with a warning. The server checks the presets on the scoreboard's beat (twice a second) once the player has had forces; a loss is checked before a win. The `eliminate` loss does not apply when the victory is `script` (only the mission ends such a level, apart from a defeat rule that names something else). A `destroy-named` rule counts only objects that were built; if none was, it never fires. `win()` and `lose()` end the level whatever the presets say.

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

**Constants.** Every named thing is a constant of the script: a region `R_`, marker `MK_`, path `P_`, named object `U_`, faction `F_`, trigger `T_`, class `C_`, string `S_`, objective `O_` and (in a campaign) campaign level `L_`, followed by the name in capitals with each run of characters other than letters and digits turned into one underscore (region `North_Gate` is `R_NORTH_GATE`, class `Laser Turret` is `C_LASER_TURRET`). Names that give the same constant are a clash: the first keeps it, the later ones get none and a problem is reported. Values: the index in the level's own list (regions, markers, paths, strings, triggers and objectives in file order, named objects in the order they appear in `objects`), a faction is its slot, a class its place in the class table (the level's classes first, then the starter, drone and neutral classes), a campaign level its place in the campaign's `maps` list (see "Choosing the next level"). The script also has `DEFAULT` (-1) and `END` (-2) for `next`, and `HIDDEN SHOWN DONE FAILED ON OFF ALL ANY MATTER UNITS MOVE ATTACK HARVEST STOP CHARGE DOCK REPAIR DRY RAIN STORM HEAT DUST MIST NATURAL`.

**Events** (`on(Name, { settings }, (params) => { ... })`): `Start`; `Every { ticks }`; `Timer { ids }` (from `after`); `Entered` and `Left { region, faction, unit }` (`unit` is a `U_` name: only that one fires it; params `unit`, `faction`; membership is checked every 5 ticks, only for regions a trigger names, at most 16; units already inside at the start do not count); `Destroyed { unit, class, faction }` (params `unit`, `faction`); `Built { class, faction }` (a construction site finished; param `faction`); `Held { faction, what, atLeast, class }` (matter in silos or unit count reaches the threshold; checked every second; fires again only after it dropped below). Settings left out mean "any".

**Later events** (ids 26 to 29): `Produced { class, faction }` (a factory finished a unit; params `faction`, `class`); `Damaged { unit, class, faction, minAmount }` (params `unit`, `faction`, `amount`; the first 64 hits of a tick are kept and at most 16 raise the event); `ObjectiveDone { objective }` (param `objective`; raised on the step after it became DONE); `PlayerChoice { choice }` (param `choice`, 1 to 99, sent by the client message `choice`; at most 4 a step; the game has no prompt that sends it yet, only the dev tools do).

**Later calls**: world `drop(F, MK)` (one pod at a time per faction), `terrain(MK, radius 0-6, elevation -9..8)`, `explode(MK, radius 1-8, damage 1-1000)` (up to 128 things), `fire(MK, count 1-8)`; units `stun(U, ticks 1-600)`, `breakModule(U, index)`, `repair(U)`, `setModule(U, index, ON|OFF)`, `patrol(U, MK_A, MK_B)` (idle units attack-move to the other end, at most 8, `patrol(U, ANY, ANY)` ends it); computer factions `aiAttack(F, MK)`, `aiPace(F, 25-400)`, `aiOn(F)`, `aiOff(F)` (0 for a faction with no AI). `drop`, `terrain`, `explode` and `fire` share 8 uses a step; the rest are refused and logged.

**Calls** (all whole numbers; each has a cycle cost, and a trigger run may use at most 4096 cycles): `spawn(class, faction, marker, count)` (count up to 16), `remove(object)`, `give(faction, matter)`, `field(marker, amount)`, `weather(sky, intensity)`; `order(object, type, marker)` (the owner's own order path), `setOwner`, `setHp`, `setEnergy`, `hold(object, on)`; `immune(faction | ALL, on)`, `immuneNow(faction)`; queries `count(faction, class, region)`, `alive`, `inRegion`, `pool(faction)`, `time()`; `objective(O_X, state)`, `win()`, `lose()`, `enable(T_X)`, `disable(T_X)`, `after(ticks, id)`; and the blocking `wait(ticks)`, which pauses that trigger and carries on at the next statement. A call that returns a value is bound with `const x = spawn(...)`.

**Cutscenes** (blocking calls; each pauses only its own trigger and carries on at the next statement, so a scene reads from top to bottom): `cutscene()` starts a scene and stops the world (the bots and the simulation are not stepped; the mission still runs); `cutscene(RUNNING)` starts one that leaves the world running (use `hold` and `immune` for what must stand still or stay safe); `endCutscene()` ends either. Inside a scene: `say(S_KEY, ticks)` shows the string's speaker and text and waits `ticks` (10 a second; left out or 0, the length follows the text), `camera(MK_X, zoom, ticks)` moves the camera to a marker (`zoom` in percent, 100 or 0 normal, 100 to 800) over `ticks` (0 is a cut) and waits, `follow(U_X, zoom, ticks)` is `camera` onto a named unit: the camera eases onto it over `ticks` (0 is a cut) and waits that long, then keeps the unit centred until the scene ends or another `camera` or `follow` comes; if the unit dies the camera stays where it fell and the wait ends early (a skipped scene cuts straight through), `fade(ON | OFF, ticks)` fades to or from black and waits. `say` also works outside a scene (a line over the running game); `camera`, `follow` and `fade` outside a scene do nothing. A scene has its own clock, one count per server tick whether or not the world steps: blocking calls wait on it, while `Every`, `Timer`, `after` and `time()` count world ticks, so a pausing scene stops them. The player's Skip (Esc, or the Skip button) makes every blocking call of that scene return at once and stops its cues, while every other call still runs, so the world ends up as if the scene had been watched; a scene that has not ended after 6000 ticks, or whose trigger faults, is ended by the director. Orders from the player are refused while a scene is on. At most 8 cues are sent in one tick. Cues only change what the player sees (`cue` messages: `say`, `camera`, `fade`, each with an id and a length in ticks); `missionState` carries `scene` (`paused` or `running`) and `skipping`, and is sent whole, with the cues now on show, to a client that joins mid-scene. Overlays (ping, highlight), effect and sound cues are not built yet.

**NPC comms** (`comms(S_KEY, BOTTOM | CRITICAL | MODAL, ticks?)`, `commsWait(S_KEY, mode, ticks?)`): a message from an NPC, shown with the string's speaker, its portrait (the string's own, else the speaker table's, else a CRT static screen), its text and any `help`, typed out with the briefing annotation (`[wait 2s]`, `[play sound]`; other tags are ignored by the box and flagged by the editor; a `[say]` tag inside a message is ignored, the message has its own speaker). `BOTTOM` is a non-modal box over the bottom of the playfield: the game keeps running and takes the player's input as usual. `MODAL` is a centred box over a dimmed screen that holds the keyboard and clicks until the player closes it (click shows the rest of the text, then closes; Esc or Enter close at once); a modal never pauses the world by itself, so wrap it in `cutscene(PAUSED)` / `endCutscene()` when the world must stand still, and while a modal is up Esc closes it instead of skipping the scene. `CRITICAL` shows where `BOTTOM` does, but is never cut off. `comms` does not wait; `commsWait` returns when its line has been spoken for its whole length, or at once (on the next step) when it is cut off or not spoken. Reduce motion: no typing, no slide, a still static frame.

**Who talks when.** Lines sent by one run of a trigger handler (including what it sends after a blocking wait) are one conversation and play in order; two firings of the same handler are two runs. Otherwise the newest line wins:

- A line from another run cuts off a `BOTTOM` line and plays at once. The rest of the cut conversation is not spoken: each such line is sent first, as a `comms` cue with `silent: true` and `ticks: 0`, for the history only. Later `BOTTOM` lines of that run are silent too; its `CRITICAL` lines are still spoken, and one already waiting is not dropped.
- `CRITICAL` and `MODAL` lines are never cut off; new lines wait. Waiting ones play in order. Of waiting `BOTTOM` lines only the conversation that spoke last is kept; a `CRITICAL` line from another run silences the waiting `BOTTOM` ones too.
- At most 8 lines wait. What does not fit goes out silent (a `CRITICAL` line takes the place of a `BOTTOM` one if it can). At most 16 silent cues are sent in a step; they are not counted among the 8 cues a tick. Lines of a skipped scene are sent silent.

So: a reaction that ends a step and the first line of the next go in the same handler, reaction first; a line meant for later goes in its own `Timer` handler, not after a wait; a bit of colour that should not cut anybody off asks `if (speaking() == 0)` first (`speaking()` is 1 while a `comms` message is on show or waiting). Keep `CRITICAL` for alarms the player must act on, something about to be lost, and the last words before a win or a defeat.

**Length.** `ticks` if the script gives it; else, for a string with `voice`, `ceil(ms / 100) + 10` (the words show for half a second, the recording plays, and half a second passes before the next line; the game runs on throughout); else from the text and its waits. Never under 10. The player can only close a message sooner, so the server's schedule, and with it determinism, never depends on a client. Each message is one `comms` cue (`mode`, `speaker`, `text`, `portrait`, `voice` as the recording's sound tag, `help`), written to the mission log, and resent with its remaining ticks to a client that joins while it is up.

**History.** The last 50 messages (`comms` lines including silent ones, `say` lines, and hints, as kind `hint` with no speaker) are kept, with `cut` set on those cut off or never spoken, and sent as `commsLog` to a client that joins a mission under way, before the cues now on show.

**Pointing at the screen** (`point(UI_X)`): an overlay on a part of the player's screen (`UI_UNITS MATTER ENERGY OBJECTIVES COMMS SELECTION ORDERS BUILD GROUPS MINIMAP SIGHT RADAR ALERTS MODULES PLAYERS DOCS`, each with the `UI_` prefix). It returns an id, counts towards the 8 overlays, and goes with `clearOverlay`; pointing at the same part again returns the same id. `missionState` lists it as `{ id, x: 0, y: 0, w: 0, h: 0, unit: -1, ui: 'units' }`.

**The `Interface` event** (`on(Interface, { action: ACT_OPEN, part: UI_COMMS }, (action, part, unit) => ...)`): the player used the interface. `action` is `ACT_OPEN`, `ACT_PICK_CLASS`, `ACT_CAMERA`, `ACT_SELECT`, `ACT_SAVE_GROUP` or `ACT_RALLY`; `part` is the `UI_` number opened (with `ACT_OPEN`) or -1; `unit` is the `U_` constant of the unit selected (with `ACT_SELECT`), or -1. Each setting is -1 for any. It comes from the client message `uiUsed`, so it is only a hint and a mission should always have another way on. A report naming a unit the player does not own is ignored; at most 4 are raised a step, 8 wait and the rest are dropped.

**Spawn groups, objective state, the player's HQ and more** (added after the tutorial rebuild; the Docs pages list each call from the host): `spawn(C_X, F_Y, MK_Z, n, group)` with a group number 1 to 8 keeps the new units in that group (at most 32 live units; the call makes fewer when it would overfill), and `orderGroup(group, type, MK)`, `holdGroup(group, ON|OFF)`, `removeGroup(group)`, `groupSize(group)` and `groupIn(group, R_X)` handle them together; without a group `spawn` is as before. `objectiveState(O_X)` reads HIDDEN, SHOWN, DONE or FAILED back (-1 for none). `U_HQ` and `U_BUILDER` name the player's headquarters (bound when the pod lands, or at the start of a ready-made base) and Builder (bound when it walks out of the pod); a level that has its own object by either constant keeps it. `Built` takes a `region` (the building's centre tile must be inside), `Held` takes `what: HARVESTED` (matter the faction's harvesters have taken from fields since the match began; spending does not lower it), `timeLeft()` is the `survive` clock in ticks (-1 without one), `aiNoAttack(F_X, ticks)` holds a computer faction's attack waves back (0 to 36000 ticks) without stopping its economy as `aiOff` does. A level class's `program` may be written as text as well as the stored JSON.

**Hints, choices and landing** (`hint(S_X, ticks?)`, `ask(S_prompt, S_a, S_b)`, `ask3`, `ask4`, event `Landed { faction }`, `Built { starter }`): `hint` shows a short banner under the objectives panel (not part of a scene, does not wait, also written to the mission log; length from the text when left out; counts toward the 8 cues a tick). `ask` shows a prompt with two to four buttons made from strings (the text of each, the speaker unused) and returns at once; the pick arrives as `PlayerChoice` (1 for the first button). It is named `ask` because `choice` is the setting of `PlayerChoice`. `Landed` is raised once for each drop, on the step after the pod's headquarters stands; `Built` with `starter: 0` leaves out the starting base a pod's Builder raises (default 1: counts as before).

**Points of interest** (`poi(MK_X)`, `poiRegion(R_X)`, `movePoi(id, MK_X)`, `clearPoi(id | ANY)`, query `poiShown(id)`): `poi` marks a spot the player should go to, shown as a slowly bouncing triangle on the map that stays visible through the fog of war. It returns an id (0 when 16 are already shown or the marker does not exist). The server decides when it goes: every half second it checks whether the player's side (its team too) can see the spot's tile, and once it can, the point is removed for good, so a refresh or reconnect never brings it back (`missionState` carries the current `pois`, whole, also on join). A script that wants it again calls `poi` again (it is a new point with a new id, and it too goes as soon as the spot is in sight). In a level with fog switched off nothing is hidden, so points stay until `clearPoi`. A script can tell that one was seen with `poiShown(id)`, or react to it with the event `Seen { poi }` (param `id`: the id `poi` returned; setting `poi`, -1 for any): it is raised once per point, on the step it goes from the map, so `on(Seen, { poi: 2 }, () => { ... })` can mean "the player found the camp". Clearing a point with `clearPoi` or `movePoi` does not raise it, and in a level with no fog it is never raised. They are drawn even during a cutscene.

**Overlays and cues** (`highlight(R_X)`, `arrow(U_X)`, `clearOverlay(id | ANY)`; `effect(FX_EXPLOSION | FX_SPARKS | FX_SMOKE, MK_X, size?)`, `sound(SND_PING | SND_ALARM | SND_BEACON | SND_RUMBLE)`, `music(S_X)`, `musicClear()`): `highlight` outlines a region on the map and `arrow` puts a bobbing arrow over a named unit the player can see; each returns an id (0 when 8 are already up or the target is missing) and stays until `clearOverlay` (an arrow also goes when its unit does). The effect, sound and music calls are cues: visual or audible only, nothing is hurt, they count towards the 8 cues a tick and a skipped scene does not show them. For `music` the string's text is a track id the server lists; an unknown id is ignored.

**Immunity** (`immune`, `Simulation.immune`): while on for a faction, `Simulation.damage` returns at once for anything it owns, so nothing loses hit points or modules to a hit (shots, missiles, shells, fire, lava and the void all arrive through that one call; nothing else lowers hit points). It does not cover things that remove a unit without a hit: demolishing, `remove()`, the dev commands and `setHp`. `ALL` means every faction of the level. Nothing switches it on or off but the script (and the dev tool).

**Ending the level.** `win()` and `lose()` end the match whatever the `victory` preset says (the human wins, or the opposition does). With `victory: script` the level ends only that way; with another preset the usual rule also applies.

**Choosing the next level.** A level played in a campaign normally leads to the next id in the campaign's `maps` order. A script can choose another with `next(L_X)`, where `L_X` is the constant of a level of the same campaign (`L_` plus the level's file name in capitals with runs of other characters as one underscore: `02-rescue` is `L_02_RESCUE`; the constants exist only for levels the campaign lists and that load). `next(END)` finishes the campaign after this level, `next(DEFAULT)` clears an earlier choice (the campaign's order again). Call it any time before `win()`; the last call before the win decides, so a script can set a default in `Start` and override it in a trigger that sees how the level went (an objective failed, a unit lost). It costs 3 cycles. The level itself and numbers that are not a level are refused (logged in the mission log, returns 0). A level run outside a campaign (a single level, or the editor's Test room opened for a level that is not saved in a campaign) has no `L_` names; `next(END)` and `next(DEFAULT)` are accepted and only logged. The editor's Test room knows the campaign of the level being edited, so a branch can be tried: the Test button sends the campaign and level id with the level. The server sends the result with the win: `matchOver.next` is the chosen level's id, or the next in order, or `""` when the campaign is finished (the last level, or `next(END)`); an id the campaign does not have is replaced by the next in order. The client follows it for the post-win button and for saved progress, which is kept by level id (levels won, levels open, finished or not), so a branch not taken stays "Not reached" in the campaign overview. Dev tools can set the choice during a match (Mission tab, Next level).

### strings

`{ "<key>": { "speaker": "...", "text": "...", "help": "...", "voice": { "tag": "...", "ms": 2400 }, "portrait": "..." } }`. `help`, `voice` and `portrait` are optional. `help` is shown under the line and never spoken (`[key <control>]` becomes the player's own key); it is capped like `text`. `voice` is the line's recording: its sound tag (small letters, digits, dots, hyphens and underscores, up to 80, starting with a letter or digit) and its length in milliseconds (a whole number, 100 to 60000), by which the server times the line; one that does not fit is dropped with a warning. **A level file is untrusted, so a portrait is never a URL**: it is a plain image file name (png, jpg or webp, no folders, up to 100 characters) in the campaign's `images/` folder, which the client fetches only through the campaign images route (`GET /api/v1/campaigns/<id>/images/<name>`), or the id of a portrait the game ships (`ENGINE_PORTRAITS`, none yet). `http(s)` addresses, `//`, `data:` and `javascript:` references, paths and anything else are dropped with a parser warning, and the client never fetches a third-party address. The old free-form portrait ids (no image extension) are dropped the same way. A string's `portrait` overrides the **speaker table** `"speakers": { "<speaker name>": "<portrait>" }` (top level, up to 64 entries, same rules, an entry that does not fit is dropped with a warning), so a portrait is set once for every line a speaker says; the editor's Strings tab edits both. With no portrait (none set, rejected, or the picture fails to load) the box shows a CRT screen of dark static instead: a valid look, not an error. Keys: letters, digits and underscore, starting with a letter, up to 40 characters; up to 512 entries; `speaker` up to 40 characters, `text` up to 2000.

## Caps

All are exported as `LEVEL_CAPS` in `parse.ts`; input over a cap is trimmed with a warning (a map outside 24 to 192 either way is refused).

## Building

`createLevelMatch(doc, { owners?, seed? })` returns `{ sim, doc, owners, named, pendingStarts, problems }`.

- **Owner ids.** Slot 0 is the neutral owner 0. Every other slot is the owner with the **same number** unless `owners` maps it to another id (the server will pass the ids it assigns to the players). Owner ids must be unique and above 0; a bad mapping throws.
- **Order of work** (so the result is the same every time): terrain, climate, teams, features in listed order, resource fields, the level's classes (in listed order, for each owner in listed order), the starter base of each computer or scripted faction with a `base` start (in faction order), then placed units and buildings in listed order, then starting matter.
- **Classes.** A faction's starter classes are defined when something of theirs needs one (a placed unit, or a base start, which defines the whole set). The player's whole starter set is defined by the caller's start. `setUpPlayer`, `scheduleDrop` and `adoptAi` keep a class the owner already has (by name) rather than defining a second one, so a caller may apply a start to an owner who already has a placed starter-class unit.
- **Problems** (an object that does not fit, a class that will not build, a program that does not compile) are listed in `problems`; the rest is built. Units are placed at the centre of their tile; if the tile does not fit the hull the unit is moved to the nearest one and a problem is reported.
- `fog` sets `Simulation.requirePlacementVision`; `climate` sets the weather limits, the start time and the light range (`climateOf`); `unitCap` sets `Simulation.unitCap` (the server refuses a produce order once the player owns that many units); `team` sets the allies.
- Nothing is stepped: the simulation is at tick 0.

## How v1 maps onto v2

The v1 map file (`campaigns/<id>/maps/<map>.json`, see `campaigns/README.md`) describes a level the old way: a layout and seed, or drawn terrain, with a fixed human start and one standard bot. v2 writes down what that produces. Migration (`migrateV1`, package M1b) builds the level the old way once and writes out what it made. The old server put the human and the bot in random corners; a level has to say where, so the migrated levels drop the player at the top-left (HQ on tile 6, 6) and place the bot's base in the bottom-right corner.

| v1 | v2 |
|---|---|
| `name` | `meta.name` |
| `briefing.title`, `story`, `objectives`, `tips` | `meta.briefing` (same fields) |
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
