# Level editor plan

A built-in level editor for authoring campaign missions: terrain, placed objects, regions, mission scripts (triggers), objectives and narrative presentation (dialogue, camera moves, overlays, effects). It replaces the Tiled workflow in `editor/`.

Written 2026-11-16; revised the same day with the user's decisions (section 6, nineteen so far) and after a review against the code (section 8 lists what that review changed). Nothing here is built yet.

Documents moved on 2027-01-01: `docs/level-format.md` below is now [level-format.md](level-format.md), and the other `docs/` pages are listed in [the design index](../README.md).

## 0. Status and how to resume

Implementation started 2026-11-16. One coordinating session hands each work package to a Sonnet subagent; nothing is committed (the user commits). **To resume after a stop:** read this table, then the newest `PROGRESS.md` entries that start with "Level editor", then `git status` for files under the folders named here. A package marked *in progress* may be half done: its checkboxes in section 4 and its `PROGRESS.md` entry say how far it got. Re-run `npm run typecheck` and the package's own tests before building on it.

| Package | Scope | State |
|---|---|---|
| M1a | Engine: `engine/src/level/` (types, parse, serialise, build), `docs/level-format.md`, tests | **done 2026-11-16** (typecheck clean, `level.test.ts` 11 cases; not yet used by the server). Notes for later packages: `LevelDoc` has a top-level `seed`; slot 0 is neutral, other slots map to the same owner id unless `options.owners` says otherwise; `ownerColour` (`renderer.ts`) is a pure function of owner id, so level colours need a per-owner override it consults; run vitest from PowerShell, not Git Bash |
| M5a | Engine: flow events and blocks per host, blocking calls (Spike A), tests. Client host parameters done with M6 | **done 2026-11-16** (engine half; client half 2026-11-17; typecheck clean; golden test over 53 built-in programs unchanged; `flow-host.test.ts` 16 cases). Notes for M5b: `FlowHost.events` / `.blocks` built with `makeEventTable(defs, custom)` and `makeBlockTable`; the mission host uses `custom: false` (coordinator's decision: triggers do not invent events, and unit event names are then rejected) and event ids above 14 (the runtime hard-codes unit ids 1 to 14); a blocking call is `blocking: true` on its `BuiltinSig`, reads `fs.blockToken`, and the host resumes it with `resumeBlocked(fs, token, result)` (false means not resumed: retry) or drops it with `cancelBlocked`; at most 32 suspended handlers per program. **Never regenerate `engine/test/fixtures/flow-host-golden.ts`** |
| M1b | Server loads v2 levels, `Match` factions from the level, migration of the six levels, `AiPlayer` home tile | **done 2026-11-16** (typecheck clean, server tests 121 pass; not seen in a browser). All six levels are v2 and the v1 reader is gone; the v1 originals (three had uncommitted edits) are kept in `scripts/v1-level-backup/`. Notes: `server/src/levelMatch.ts` sets a campaign room up from the level, with small hooks in `match.ts` (`levelRoom`, `levelBots`); `adoptAi(sim, owner, {home, enemies}, pace, level)` starts a bot away from the corners; `defineClassOnce` stops duplicate classes; migrated bots are `start: none` with their base as placed objects; the human always drops top-left and the bot is bottom-right (the old server picked corners at random); victory: the human wins when every `bot` or `scripted` faction that ever had forces has none. Faction colours are not applied on the client yet (hook: `ownerColour` in `renderer.ts`) |
| M2a | Client only: Spike B, editor shell in `client/src/leveleditor/`, entry buttons, file store (Download / Open file) and draft, terrain palette and tools, undo | **done in code 2026-11-16 (editor shell, palette, terrain tools, undo, files, briefing, problems; typecheck clean, `leveleditor.test.ts` 24 cases; never seen in a browser; per-level Edit buttons and named levels wait for M2b)**; earlier note: first pass stopped 2026-11-16 for budget (typecheck clean; only `leveleditor-feed.test.ts`, 4 cases, was run). Done: Spike B (the unchanged renderer works from a `ClientState` fed by `leveleditor/feed.ts`; a full rebuild of 192x192 with 200+ objects is about 4 ms; no edits to shared client files) and the logic modules `feed.ts`, `doc.ts`, `terrainTools.ts`, `history.ts`, `draft.ts`, `store.ts`, `problems.ts` (all but the feed untested). **Left: the whole visible editor** (DOM shell, CSS, palette, entry buttons on the menu and Campaigns screen, `?editor`), a `Renderer.destroy()` seam, the Dockerfile marker string, the `STYLE.md` section, tests for the tools, undo, resize, generate and problems, and fields/features from Generate. Nothing is reachable from the menu yet. Nothing was seen in a browser |
| M2b | Dev server store (list, read, write levels in `campaigns/`), per-level Edit buttons, Save into the repo | **done in code 2026-11-16 (endpoints and store tested; editor dialogs and Edit buttons never seen in a browser)** |
| M3 | Placing objects, factions, regions, markers | **done in code 2026-11-17** (`objectTools.ts` mouse model, `inspector.ts` factions and selection panels, `scatter.ts`, palette sections; typecheck clean, client tests pass; never seen in a browser, see TODO.md; faction colours on the map itself and level classes in the palette are left) |
| M4 | Play-test loop | **done in code 2026-11-17** (Test button, `server/src/devTestLevels.ts`, `?test=<id>`; server tests pass; not seen in a browser; test options and mission log not done) |
| M5b | Mission runtime: director, triggers, objectives, win and lose | **first slice done 2026-11-16** (engine and server; headless tests; no client UI; cutscenes, cues and the Dev Options Mission tab are left; see its PROGRESS entry) |
| M6 | Triggers tab, strings tab, client host parameters | **done in code 2026-11-17** (`leveleditor/triggersPage.ts`, `stringsPage.ts`, `missionScript.ts`, `missionCheck.ts`, `rename.ts`, `pick.ts`; client flow code takes a host; mission API pages; logic tested, UI never seen in a browser; see TODO.md. Portraits: done in code 2026-11-17 (see Remaining work); the script is one editor with the selected trigger as the cursor, not one editor per trigger) |
| M3b | Level classes, locks, part limits | **done in code 2026-11-17** (engine, server and client enforcement and tests pass; Level rules tab section, level classes in the palette and the Designer's badges, locks and limits never seen in a browser, see TODO.md; count caps and campaign-wide defaults done 2026-11-17 (UI not seen in a browser); left: weather part of the tab, campaign pane showing defaults; see its PROGRESS entry) |
| M3e | Level settings: weather, time of day, light range, fog, seed, unit cap, victory and defeat presets | **done in code 2026-11-17** (engine format and game, server, client sync, dev command and the editor group all tested; the editor group and its dual sliders never seen in a browser, see TODO.md; left: the weather preview in the editor) |
| M3c | Library, deck, campaign designs | **done in code 2026-11-17** (design file v3 with deck flag, library and deck panel, `DesignStore` takes a store, campaign stores with level-class versions, parking, save and move to library, briefing start choice and picker, reset offers clearing designs; engine and client tests pass; nothing seen in a browser, see TODO.md; see its PROGRESS entry) |
| M3d | Pause while designing | done 2026-11-17 (server test passes; browser check in TODO.md) |
| M7a | In-match objectives panel (`missionState`), Dev Options Mission tab | **done in code 2026-11-16** (objectives panel top left of the playfield, Dev Options Mission tab, trigger names sent to dev servers only; unit and server tests; not seen in a browser, see TODO.md; `client/src/objectives.ts`, `objectivesPanel.ts`, `main.ts`, `style.css`, `devTools.ts`, small edits to `match.ts` / `protocol.ts`) |
| M7b | Cutscenes and cues: `cutscene`, `say`, `camera`, skip, scene pause (engine, server and client) | **vertical slice done in code 2026-11-17** (`cutscene` / `endCutscene`, `say`, `camera`, `fade`, scene clock, skip, scene pause, `cue` messages, `skipScene`, dialogue box, bars, fade, camera cues, Dev Options Skip and End; headless, server and logic tests pass; **never seen in a browser**, see TODO.md). Left: overlays (ping, highlight, arrow), effect and sound cues, follow-unit and path cameras, title cards |
| UI-1 | Left pane as a section rail with overlapping flyout panels (user request 2026-11-17; see the UI-1 section) | done in code, not seen in a browser (checks in `TODO.md`); right-pane treatment undecided |
| Mission gaps | `hint`, `ask` (client choice prompt), `Landed`, `Built starter: 0`; First Steps updated | **done in code 2026-11-17** (engine, client logic and server tests; banner and prompt never seen in a browser) |
| Next up | Browser verification pass, M8 storyline rebuild (First Steps first), end-of-campaign screen, music and briefing images, faction colours on the map (renderer seam), M7 overlays and effect/sound cues, POI `Seen` event and edge arrow, per-trigger editors and portraits (M6), count caps and campaign-wide limits (M3b), editor weather preview, region/path dragging, right-pane treatment | see Remaining work below |
| M8 | Campaign pane, storyline rebuilt, Tiled deleted | **campaign pane done in code 2026-11-17 (dev endpoints, pane, briefing dialog; tested logic, never seen in a browser); storyline rebuild, Tiled deletion and end-of-campaign screen not done** |

**Remaining work (2026-11-17):**

- Browser verification pass of everything marked "not seen in a browser" (`TODO.md`).
- M8: rebuild the storyline levels in the editor (First Steps first); end-of-campaign screen, campaign music and briefing images. Campaign branching (`next(L_X)`, 2026-11-17) is done in code: see `docs/level-format.md` "Choosing the next level".
- Faction colours on the map: **done in code 2026-11-17** (`setOwnerColours` seam, `welcome.colours`; not seen in a browser).
- M7: POI `Seen` event and edge arrow (overlays and effect/sound/music cues done in code 2026-11-17).
- M6: NPC comms and portraits **done in code 2026-11-17** (`comms` / `commsWait`, speaker table, `[say Name pic]` briefing speakers, CRT static fallback; not seen in a browser). Showing portraits in the cutscene `say` box is not done (say shows speaker and text only).
- M3b: count caps per part kind and campaign-wide limits.
- Right-pane treatment. (Weather preview done in code too.) (Arrow nudge, region and path dragging done in code 2026-11-17, not seen in a browser.)

**Visibility:** dev builds only (`__WST_DEV_TOOLS__`, `devMode()` in `campaignMenu.ts`), like Campaigns today. No changelog entries until it goes live (`STYLE.md`, "Unfinished features"). The design still allows releasing it to players later.

**Naming:** call it the **level editor** in code and docs. `client/src/editor.ts` is already the program text editor and `editor/` is the Tiled kit, so new code goes in `packages/client/src/leveleditor/`, `packages/engine/src/level/` and `packages/engine/src/mission/`. Keeping to those folders also keeps edits out of the shared hot spots (Challenge 10).

**Testbed:** `campaigns/tutorial/maps/01-first-steps.json` is the first level to be rebuilt end to end (section 7).

---

## 1. Where we are

| Have | Where | What it means for the editor |
|---|---|---|
| Campaign folders and level JSON (briefing, `map` layout/seed or drawn `terrain`, `climate`, `victory: eliminate`, reserved `triggers`) | `campaigns/`, `server/src/campaign.ts` | The format to replace with a versioned one, with a migration |
| Tiled kit | `editor/` | Rock digits only: no liquids, no objects. Never used for a real map; deleted 2026-11-17 (decision 5) |
| `createMatch(seed, MapDefinition, scenario)` | `engine/src/game/map.ts` | Places corner fields, centre fields, wanderers, outposts and features from the RNG. A level needs exact placement |
| Engine-level dev helpers: `devSpawn`, `devRemove`, `devPaintTerrain`, `devGive`, `devFire`, `devHeal`, `devFinishSites` | `engine/src/game/dev.ts` | Most world actions the editor and the triggers need already exist as engine functions |
| Flow language: IR, text form, graph view, compiler, checker, VM | `engine/src/flow/`, `client/src/flow/` | The VM and compiler already take a host (`runFlow<Ctx>(fs, api, ctx, …)`, `FlowHost`). Events and blocks do not: `EVENT_BY_NAME` is used at about ten call sites in `check.ts`, `compile.ts`, `config.ts` and `text.ts`, and `BLOCKS` / `BLOCK_BY_NAME` (`flow/blocks.ts`) are a global, unit-only table |
| Long-running calls with outcome chains (`harvest(f, { full: () => {…} })`) | `Op.Latent`, `enqueueContinuation` (`flow/run.ts`), `game/activity.ts` | A way to resume a handler later already exists, but as nested callbacks. Cutscenes need it flat (M5b) |
| Program-level variables (`let x = 0`), event filter on raise (`raise(…, accept)`) | `flow/` | Shared mission state and per-trigger enable/disable come free |
| Bots are stepped by the server, not the simulation (`bot.controller?.step()` then `sim.step()`); `AiPlayer` scouts the four `CORNERS` and `setUpAi` takes a `Corner` | `server/src/match.ts`, `game/ai.ts` | The mission director fits the same pattern as a bot controller. The AI needs work before it can live anywhere but a corner |
| Pause: a list of reason strings; commands still apply and frames are still sent while paused | `Match.pauseReasons`, `Match.tick` | A pausing cutscene can apply world changes while time stands still, but needs its own pause kind so the client does not show the pause notice |
| Designs: classes matched by name; `loadDesignsInto` retires own classes that the loaded set does not mention; the client autosaves `snapshotDesigns()` (every class the player owns in this match) over the saved set | `game/simulation.ts`, `client/src/designs.ts` | Level classes and part limits collide with all three behaviours (Challenge 15) |
| Every class definition passes through `BlueprintRegistry.define` | `game/blueprint.ts` | One place to enforce part limits |
| The client fills `ClientState` in `main.ts`'s message handler; the renderer takes a `ClientState` and a `ViewState`; a spectator with fog off sees the whole map | `client/src/main.ts`, `state.ts`, `renderer.ts` | The editor can drive the unchanged renderer with a small feed of its own (Challenge 1) |
| HTTP `POST` with a capped JSON body and a per-address limit | `server/src/server.ts` (rooms) | The pattern for the dev save endpoints |
| Production build check: the Dockerfile greps the bundle for `dev-panel`, `Dev Options`, `Dev Rooms`, `__wstGraph` | `Dockerfile` | Add an editor marker string to that list |

There is **no replay system** today (only comments about one), so determinism is a rule to keep, not a feature to maintain.

`PLAN.md` "Campaigns" items 1 to 4 (triggers, victory conditions, scripted starts, Tiled object layer) are covered here; the Tiled object layer is dropped.

---

## 2. Shape of the solution

```
            ┌───────────────── level document (wst-level v2 JSON) ─────────────────┐
            │ meta · terrain · features · factions · objects · regions · markers    │
            │ paths · level classes · part limits · triggers · strings · objectives │
            └──────────────────────────────────────────────────────────────────────┘
                 ▲ edit                     │ load                      │ load
   ┌─────────────┴────────────┐   ┌─────────▼──────────┐     ┌──────────▼───────────┐
   │ Level editor (client,    │   │ engine/level:      │     │ engine/mission:       │
   │ dev only): palette,      │   │ parse, validate,   │────▶│ MissionDirector runs   │
   │ drag and drop, triggers  │   │ migrate, build sim │     │ the triggers each tick │
   └─────────────┬────────────┘   └────────────────────┘     └──────────┬────────────┘
                 │ LevelStore: dev server (campaigns/) | download/upload  │ cues
                 ▼                                                        ▼
         server: campaigns/ folder,                         client: dialogue, objectives,
         in-memory play-test levels                         camera, letterbox, pings, fx
```

1. **One level document holds everything**, including embedded designs for level-only units and buildings, and the player's part limits. The engine owns its types, parser, validator and migration, shared by server, client and tests.
2. **The level file is fully explicit.** Terrain is always stored as rows, and every field, feature, unit and building is listed. Building a match from a level draws no random numbers, so a level never changes when the map generator does. "Generate from a layout and seed" is an editor action that fills the document, not something the game does at load.
3. **The editor is click and drag.** A palette of terrain, resources, features, units, buildings and markup; pick an owner, then click or drag on the map. The inspector edits the selection. Typing is only for names, dialogue and trigger bodies.
4. **The document is the truth; the view is rebuilt from it.** The editor builds a local, never-stepped `Simulation` from the document and shows it with the game's own renderer. After an edit it rebuilds that simulation (only terrain strokes are patched in place), so undo, redo and every tool share one code path.
5. **Play-testing runs the real thing**: the editor sends the unsaved document to the dev server, which starts a campaign room from it.
6. **Mission scripts are triggers**: small event-driven scripts, each one event block plus a body. They are written in the flow language on a **separate host** (`MISSION_HOST`) with its own events, calls, constants and blocks. Unit programs and triggers never see each other's names, in the compiler, the editors, autocomplete or the docs (decision 3).
7. **A `MissionDirector` in the engine runs them**, stepped by `Match` once per server tick after `sim.step()`, like a bot controller. It is deterministic and headless-testable.
8. **Presentation is a separate channel**: the director emits *cues* (say this line, move the camera, ping that marker) and the client plays them. Anything that changes the game happens in the simulation; a cue only changes what the player sees. Cutscenes pause the world by default (decision 1).
9. **Saving goes through a `LevelStore`**: in dev builds straight into `campaigns/`; in every build, Download and Open file with the same serialiser (decision 4).

---

## 3. Order of work

The milestones below are grouped by subject. This is the order to build them in, so that something plays at every step. Each stage ends with First Steps (section 7) checked in a browser as far as that stage allows.

| Stage | Milestones | What works at the end |
|---|---|---|
| 0 | M0 | Format spec, mission API list, and two spikes (flat waits; the editor view) that decide M5a and M2 |
| 1 | M1 | A v2 level written by hand plays. The six existing levels are migrated |
| 2 | M2, then M3 | The editor draws, edits and saves terrain and objects |
| 3 | M4 | One click from editor to playing the level |
| 4 | M5a, then M5b (first slice), M6 (text view) | Triggers: objectives, win and lose, spawning, written in the editor |
| 5 | M3b, then M3c | Level-only designs and part limits; designs saved for a campaign; the multiplayer deck |
| 6 | M7, rest of M5b and M6 | Cutscenes, dialogue, camera, overlays, graph view |
| 7 | M8 | Campaign pane, storyline rebuilt, Tiled deleted |

With several agents: M5a (flow refactor) can start as soon as M0 is done and run beside stages 1 to 3, because it touches only `engine/src/flow/` and the editor code that builds on it. M7's client side can start once the cue message is specified in M0. M3b's engine half can run beside M2. **M3d (pause while designing) depends on nothing here** and can be built at any time. The deck half of M3c is also independent of the editor, but it changes how every player's designs are stored, so build it with care and on its own.

Items marked **(later)** are not needed for First Steps and should not hold up a stage.

---

## 4. Milestones

Every milestone ends with `npm test` and `npm run typecheck` passing, a `PROGRESS.md` entry and its browser checks in `TODO.md`. Each has a **Done when** line: the test that says it is finished.

### M0: Specs and spikes

- [x] User decisions (section 6).
- [x] `docs/level-format.md`: every field, limit and default of the v2 format, and the mapping from v1.
- [x] Mission API list: events and calls with argument kinds and costs, in the shape of `UNIT_API` entries; the cue message and `missionState`. **Delivered as generated reference pages in the client docs (M6), built from the mission host's metadata, not as a separate list.**
- [x] **Spike A, flat waits** (decides M5b): prove that a call flagged as blocking can suspend the handler and resume it at the next statement by reusing `Op.Latent` and `enqueueContinuation`, including inside `if` and `while`. If it cannot, fall back to outcome chains with a `sequence` block. **Result: it works** (new `Op.Block`, built on the same pending-continuation queue; no outcome chains needed). See the M5a entry in `PROGRESS.md` for the limits.
- [x] **Spike B, editor view** (decides M2): build a `Simulation` from a hand-written document, run it once through `encodeTick` (full) and `applyTick` into a `ClientState` set as a spectator with fog off, and draw it with the unchanged renderer. Measure a full rebuild on a 192x192 map with 300 objects. **Done in code and tests 2026-11-16 (feed.ts; median 3.9 ms for 192x192 with 300 objects; no renderer edits needed); not seen in a browser.
- [x] Check two things: that `AiPlayer` adopts buildings it did not place itself, and how the client assigns colours to owners today, to find where a level's faction colours override it (decision 11).
  **Finding (2026-11-17):** `AiPlayer` adopts what its owner already has: `adoptAi` (`game/ai.ts`) is documented to be created after placement and picks up the owner's existing HQ and units when it first thinks (it looks the factory up by owner), so placed buildings work. Owner colours come from `ownerColour(owner)` in `renderer.ts`, a pure function of the owner id over `OWNER_COLOURS`, with no override seam; a level's faction colours need a per-owner override that function consults.

**Done when:** both spikes have a written result in `PROGRESS.md` and the two specs are reviewed.

### M1: Level format v2 and exact level building

- [x] `engine/src/level/types.ts`: `LevelDoc`, `format: 'wst-level'`, `version: 2`:
  - `meta`: name and briefing (title, story, objectives text, tips). Music and a briefing image **(later)**.
  - `terrain`: `width`, `height`, `rows` in the `Terrain.encode()` alphabet (`0`, `1`-`9`, `a`-`i`, so liquids are included), one string per row so git diffs stay readable.
  - `features`: vents and scenery at tiles.
  - `factions`: slot number (the level's own id, mapped to an owner id when the match starts), name, **colour** (set by the level and sent to the client with the match's other set-up data; the editor warns when two factions are hard to tell apart), kind (`player`, `bot` with skill and pace and a home tile, `scripted`: no AI, moved only by triggers, `neutral`), team, starting matter, start (`drop` at a tile, `base`: the starter base at a tile, `none`: only what is placed). Exactly one `player` faction (decision 2).
  - `objects`: resource fields (tile, amount), units and buildings for any faction including the player (owner slot, class name, tile, hp %, energy %, finished or site, cargo), each with an optional unique `name`.
  - `regions` (named rectangles; polygons **(later)**), `markers` (named points), `paths` (named point lists).
  - `classes`: embedded designs (M3b). `limits`: the player's part limits (M3b).
  - `climate` (as today), `fog`, `victory` and `defeat` presets (`eliminate`, `survive`, `destroy-named`, `reach-region`, `script`).
  - `triggers` and `strings` (M5b).
- [x] `engine/src/level/parse.ts`: tolerant like `server/src/campaign.ts` (warn and drop bad parts; refuse the level only when it cannot be played). Hard caps on sizes, counts and string lengths: level files will one day come from players.
- [x] `engine/src/level/serialise.ts`: stable key order, one terrain row per line, trailing newline. The only writer, used by the dev store and by Download.
- [x] `engine/src/level/build.ts`: `createLevelMatch(doc)` builds a `Simulation` with exact placement and no random draws. `createMatch` is untouched for skirmish maps.
- [x] `engine/src/level/migrate.ts`: v1 to v2 by **building the level the old way once and writing out what it made**: terrain rows, fields, features, neutral units, and a `bot` faction with a `base` start. This is a one-off script run over the six existing levels; the old loading path in `server/src/campaign.ts` is then removed. **Done 2026-11-16** (`scripts/migrate-levels.mjs`; all six files are v2 and the v1 reader is gone). Deviation: the bot is written as `start: none` with its base as placed objects, because a `base` start cannot mirror the layout into the far corner; the human drops top-left, the bot is bottom-right (the old server chose corners at random).
- [x] Server: `campaign.ts` loads through the engine parser; `Match` sets up factions from the document in place of the fixed "human plus standard bot". `GET /api/v1/campaigns` is unchanged for the client. **Done 2026-11-16** (`server/src/levelMatch.ts`; `layout` is the constant `open` for a v2 level; as a multiplayer map a level gives only terrain and weather).
- [x] `AiPlayer`: an entry point that takes a home tile and enemy positions in place of a `Corner` and `CORNERS`. **Done 2026-11-16** (`adoptAi(sim, owner, { home, enemies }, pace, level)` in `game/ai.ts`; `setUpPlayer` keeps classes an owner already has).

**Done when:** tests pass for round trip (parse then serialise gives the same text), determinism (the same document builds the same world twice), limits (oversized or malformed input is refused cleanly) and "every file under `campaigns/` loads"; and a hand-edited First Steps with moved fields and a placed turret plays in a browser.

### M2: Editor shell, palette and terrain

- [x] Entry, all only when `devMode()`: a **Level editor** button on the main menu; a **Level editor** button on the Campaigns screen (`campaignMenu.ts`), which opens the editor's level list (user, 2026-11-16); an **Edit** button beside each level on a campaign's page, which opens the editor on that level; and `?editor=<campaign>/<level>`. Loaded by a dynamic `import()` inside `if (__WST_DEV_TOOLS__)`; add a marker string to the Dockerfile grep. (not started) **Done in code 2026-11-16, including (M2b) the per-level Edit buttons on a campaign page and loading `?editor=<campaign>/<level>`**: `?editor` and `?editor=<campaign>/<level>` (the latter opens a new level with a note), buttons on the main menu and Campaigns screen; `main.ts` imports `leveleditor/editor.ts` dynamically inside `__WST_DEV_TOOLS__`; Dockerfile grep has `wst-level-editor-draft`. Not seen in a browser.
- [x] `LevelStore` (`list`, `open`, `save`, `create`) with two stores: **File store and draft done (M2a); dev server store done in code 2026-11-16 (M2b: `devStore.ts`, `server/src/devLevels.ts`; `create` needs a campaign and id, so the editor uses `saveNew` through Save as).** (`store.ts`, `draft.ts`, tested.)
  - **Dev server store**: endpoints that exist only with `WST_DEV_TOOLS=1` and never under `NODE_ENV=production`. Ids checked against `CAMPAIGN_ID`, paths resolved inside `CAMPAIGNS_DIR` only, body size capped and rate-limited like the rooms endpoint, and a save is refused when the file changed since it was opened (Challenge 9).
  - **File store**: Download and Open file, through the engine parser and serialiser.
  - A `localStorage` draft autosaves either way.
- [x] Layout: map in the middle, **palette** on the left, inspector on the right, tabs along the top: **Map · Triggers · Strings · Briefing · Level rules · Test**. Follow `STYLE.md` and add a "Level editor" section to it. **Done in code 2026-11-16** (`editor.ts`, `editor.css`; only Map and Briefing do anything; STYLE.md has a Level editor section). Not seen in a browser.
- [x] **Palette** in sections with thumbnails: Terrain (ground, rock 1-9, shallow water, deep water, lava, void), Resources, Features, Units, Buildings (starter classes plus the level's own, drawn with `art.ts`), Markup (region, marker, path). An **owner strip** of faction chips above it sets who placed units and buildings belong to. **Done in code 2026-11-17 (`palette.ts`, `paletteIcons.ts`): folding sections with icon thumbnails, search and a section data API (`setPaletteItems`, `addPaletteSection`) for level classes; not seen in a browser.**
- [x] One mouse model for every palette item (**M2a: terrain only**: drag paints, a blue footprint ghost, middle-drag or Space+drag pans, wheel zooms; placing, selecting and the red invalid ghost are M3):
  - Click places one; drag paints terrain or places a row. A ghost shows the footprint, red where it cannot go.
  - Click selects; drag a box selects many; drag a selection moves it; Alt+drag duplicates; Delete removes; Esc or right-click drops the tool.
  - Middle-drag or Space+drag pans and the wheel zooms, as in the game.
- [x] View (from Spike B): a small feed that does what `main.ts`'s `welcome`, `blueprints` and tick handling do, into a `ClientState`. Rebuild the local simulation from the document after each edit; patch terrain strokes in place with `devPaintTerrain`'s cell list. **Done 2026-11-16**: the editor owns a `ClientState` + the unchanged `Renderer`; strokes patch cells in place (redraw throttled to 60 ms) and a release rebuilds from the document. No renderer edit was needed.
- [x] Terrain tools: brush with size, eraser, flood fill, rectangle, mirror (2-way and 4-way), resize the canvas with an anchor, and **generate from a layout and seed** (fills the document using the existing generator). Stamp (copy and paste a block), raise and lower, and layer toggles **(later)**. **Done 2026-11-16** (brush, eraser, fill, rectangle, mirror, resize with 9 anchors, generate; `terrainTools.ts` and `strokes.ts`, tested). Generate adds terrain only, no fields or features.
- [x] **Brush feathering** (user, 2026-11-16; done in code 2026-11-17, not seen in a browser): a feather setting on the brush so painted rock falls away naturally towards the edge of the brush: the chosen height in the middle, stepping down to 1 at the rim (and the same for liquid depth, deepest in the middle). A feathered stroke never lowers rock that is already higher than what it would paint, so overlapping dabs build up one outcrop. The outline under the pointer shows the inner full-height area and the feathered rim. Works with mirror and undo like any stroke; tested in `leveleditor.test.ts`.
- [x] Undo and redo: a stack of document changes, one step per drag. **Done 2026-11-16** (`history.ts`, `session.ts`, tested; buttons and Ctrl+Z / Ctrl+Y).
- [x] Problems list, live (**reachability, build problems and parser warnings only; objects on rock, overlaps and regions wait for M3**): ground the player cannot reach from their start, objects on rock or liquid, overlapping footprints, regions outside the map. The server runs the same checks on load. **Done in the inspector 2026-11-16.**
- [x] New, Open, Save, Save as, Download, Open file, with "unsaved changes" guards. **M2a done: New (size and layout), Open file, Download, draft restore, unsaved guard; M2b done in code: Open…, Save (Ctrl+S), Save as…, New campaign…, a 409 dialog (reload theirs, overwrite, cancel), drafts per level.**

**Done when:** a new 48x48 map can be generated, repainted with water and rock, saved, reloaded and comes back identical; undo returns every stroke; a production build contains no editor code.

### M3: Placing things

- [x] (**done in code 2026-11-17; never seen in a browser**) Factions panel (`inspector.ts`): add (bot, scripted), remove (with a confirm that names what goes with it; undo brings it back) and edit factions (name, kind, colour, team, matter, start none/drop/base set by clicking the map, bot skill, pace and home). Each has a chip in its colour on the owner strip. **Left: the map draws units in the renderer's colour for the slot, not the faction's** (`ownerColour` in `renderer.ts` is a pure function of owner id with no override seam, and the renderer is not this package's); the editor draws a small dot in the faction's colour on each placed unit instead.
- [x] (**done in code, not seen in a browser**) Units and buildings: place (palette Units and Buildings, built from the starter, drone and neutral classes, for the chosen owner), move, delete, box-select, Alt-drag duplicate, copy and paste (Ctrl+C, Ctrl+V), with a red ghost when the spot does not fit. Inspector: owner, health, energy, cargo, name, construction site, X and Y; several units share owner, health, energy and cargo. Level classes (M3b) are not in the palette yet.
- [x] (**done in code, not seen in a browser**) Resource fields with amounts (inspector); vents and scenery (palette Features). Generate has a tick box that also scatters fields (near each start and across the map) and features, deterministically for the seed (`scatter.ts`).
- [x] (**done in code, not seen in a browser**) Regions (drag out), markers (click), paths (click point by point; Enter or double-click finishes, Esc cancels): name, position, size, and show and hide (Markup layer tick boxes). Names are unique across the level and become trigger constants (M5b). The live Problems list asks `placementProblems`.

**Done when:** First Steps can be laid out entirely in the editor (player drop, fields, a scripted faction's turrets and units, two regions and a marker), saved, and plays through the Campaigns menu.

### M3e: Level settings (weather and other tunables)

Asked for by the user 2026-11-16. The level format already stores these (`climate`, `fog`, `seed`, `victory`, `defeat`) and the game obeys them, but no milestone gave them an editing screen. Done in code 2026-11-17 apart from the weather preview; the victory presets `survive`, `destroy-named` and `reach-region` did not exist in the game before and were built here (server `levelMatch.ts`).

- [x] (**done in code, not seen in a browser**) A **Level settings** group on the Level rules tab:
  - **Weather** (`climate`): which skies may occur (dry, rain, storm, heat, dust, mist) with a weight each, how long a spell lasts, and the wind and sunlight ranges as two-ended sliders. A "natural sky" switch clears the whole section.
  - **Fog of war** on or off.
  - **Seed**, with a "new seed" button (it drives the weather order and lightning, not the terrain).
  - **Victory and defeat**: the preset and its parameter (survive: a time; destroy-named: a named object; reach-region: a region; script: left to the triggers), picked from the level's own names.
- [x] (**done in code, not seen in a browser**) A weather preview in the editor: force the chosen sky on the editor's map, as Dev Options does in a match.
- [x] (**done: engine, server, client sync and tests; editor controls not seen in a browser**) **New settings, wanted by the user (2026-11-16)**: each needs a field in the level format (`docs/level-format.md`, parser, serialiser, tests), the game to obey it, and a control in this group:
  - **Starting time of day**, and whether the day and night cycle runs or stays fixed at that time.
  - **Starting sky**: the weather the level opens with, before the normal spells take over.
  - **Unit cap for the player** (at or below the game's own limit).
  - **Daylight range**: minimum and maximum for the day and night light level, as a two-ended slider beside the wind and sunlight ones, so a story level can be held in dusk or never reach full dark. This is the light itself (what the player sees, and night sight), separate from the existing `solarMin` / `solarMax`, which only limit what solar panels receive.
  - The client works out sun, wind and weather for itself from the seed and the tick, so every one of these must reach it with the match's set-up data (as `climate` does in `welcome`) and be applied identically on both sides; none may draw from the simulation's `Rng`.
  - A **Dev Options** control for each where one does not exist (AGENTS rule 9); the weather tab already forces sun, wind and sky.
- [ ] Per-faction tunables are already in the factions panel (M3): starting matter, team, bot skill and pace. Triggers can change the weather during play (`weather(sky, intensity)`, built in M5b).

**Done when:** a level saved with one allowed sky and fog off plays that way from the Campaigns menu; a level set to start at night with the cycle stopped stays dark on client and server alike; the daylight, wind and sunlight ranges hold in a headless test over a full day; the unit cap refuses the next unit; each victory preset can be chosen and wins the level as described; tests cover the pure edits and the round trip.

### UI-1: Editor left pane as a slim section rail with flyout panels (user, 2026-11-17; done in code, not seen in a browser)

The left pane (about 236 px) is too thin for the palette: tiles and tool options get cramped. Replace it with a narrow **rail of section buttons** and an **overlapping panel** over the main area that holds the real items. To do:

- [x] A fixed rail (about 48 px) down the left edge: one icon button per section (Terrain, Resources, Features, Units, Buildings, Markup, plus the owner strip and layer ticks if they fit), with a tooltip, an active state and a keyboard order. Clicking a button opens that section's panel; clicking it again, pressing Esc or clicking the map closes it. The rail also shows the current tool and item.
- [x] The **flyout panel** overlaps the map from the rail, wide enough for a grid of tiles with labels (about 360 px, scrolling inside), so the pane that takes space from the map is only the rail. It keeps the search box, the section's items and tool options (brush size, feather, mirror, kind) in one place. A **pin** keeps it open while painting; unpinned, it closes after an item is picked so the map is clear.
- [x] Moving the pointer over the panel must not paint or select on the map beneath it; map drags that start outside it keep working. Panning and zoom keys still work while it is open.
- [x] Reuse the palette section data API (`setPaletteItems`, `addPaletteSection`, `onPaletteChange`) so level classes keep working; remember the last open section and pin state in `localStorage`.
- [ ] Same treatment for the **right pane** if it feels cramped after this (inspector, factions, problems); decide once the rail is seen in a browser.
- [x] Small-window behaviour: at narrow widths the panel covers the map fully with a close button. Respect Reduce motion (no slide; appear in place) and focus rings per `STYLE.md`; update its Level editor section.
- [x] Tests for the pure parts (which section is open, pin, close rules); browser checks added to `TODO.md`.

### M3b: Embedded designs and part limits

- [x] (**done in code, not seen in a browser**) **Level classes** (`classes`): the Level rules tab lists them; New and Edit open the existing Designer on a level class, saved into the document. Each says which factions own it, whether the player may produce it, and whether it is `required` (always available to the player in this level; see M3c). Once defined, it appears in the palette.
- [x] (**done in code; server enforced and tested, Designer controls not seen in a browser**) **Lock states** (decision 19): each level class given to the player has a `lock`, set in the editor, with four values. It is the one rule for what the player may change; it replaces the earlier idea of deriving this from the part limits.

  | `lock` | Parts (the design) | Program (the script) |
  |---|---|---|
  | `none` (default) | May be edited | May be edited |
  | `design` | Fixed | May be edited |
  | `script` | May be edited | Read-only |
  | `both` | Fixed | Read-only |

  - **Design locked**: the Designer shows the parts but not the edit controls. Parts are fixed per class in the engine, so "editing" a design means defining a new class and retiring the old one; a design lock refuses that for this class.
  - **Script locked**: the program is shown read-only in both views and the server refuses `setProgram` for the class. It stays readable, so a tutorial can show the player how a unit works.
  - The server enforces both; the client only hides the controls.
  - An unlocked design is still bound by the level's part limits: an edit that adds a part the player is not allowed is refused, as for any class. The editor warns when an unlocked class already uses a part outside the limits, since the player could then never save a change to it.
  - `lock` and `required` are separate settings: `required` is about whether the class is always there, `lock` about whether it can be changed. A story unit that must not be touched is `required` with `lock: both`.

  The level file is never changed by anything the player does. Until M3c a reprogrammed level class lasts for that match only; M3c keeps the player's version for the rest of the campaign.
- [x] (**done and tested**) **Origin flag**: `Blueprint` and `BlueprintInfo` gain an `origin` (`level` or absent). Three places must honour it (Challenge 15):
  - `snapshotDesigns` (`client/src/designs.ts`) leaves level classes out, so they never reach the player's saved designs or a download by themselves (M3c lets the player save one they were given, by choice).
  - `loadDesignsInto` never matches a saved class onto a level class and never retires one.
  - The Designer's class list marks them as belonging to the mission, with a badge for each lock (design, script, or both).
- [x] (**done in code, count caps and campaign defaults included 2026-11-17**) **Part limits** (`limits`): checkboxes for chassis and modules in the Level rules tab, grouped as the Designer groups them, plus the starter classes the player begins with. Count caps per part kind (`limits.counts`, `limits.designs`) and campaign-wide defaults (`limits` in `campaign.json`, level overrides).
  - Enforced in `BlueprintRegistry.define` with a per-owner allowed set, so every route (designer, saved session, upload) is covered by one check.
  - The in-match Designer offers only allowed parts.
  - A saved class that uses a forbidden part is listed as "not available in this mission", not as a load error.
- [x] (**done and tested**) **Protect the player's saved designs**: in a level with limits, the match holds fewer classes than the player's saved set, and today's autosave would overwrite the saved set with that smaller one. Until M3c gives campaigns their own store, the autosave is simply **switched off in campaign matches**. M3c replaces that with saving to the campaign's store.

**Done when:** tests show that a level class is absent from the design file a client would save; that a saved class with the same name does not replace it; that each of the four lock states allows and refuses the right changes on the server, whatever the client sends; that a forbidden design cannot be defined, produced or placed; and that playing a limited level leaves the player's saved designs intact.

### M3c: Design stores: campaign designs and the multiplayer deck

Today there is one saved set (`wst-designs` in `localStorage`): every match restores all of it on joining and autosaves over all of it, and the main-menu Designer (`localdesigns.ts`) edits the same set. This milestone splits that into three, which also removes the data-loss risk in Challenge 15 at the root.

- [x] (**done in code, not seen in a browser**) **Library**: every design the player has. The existing saved set becomes the library; nothing is lost and nothing needs the player's attention.
- [x] (**done in code, not seen in a browser**) **Deck**: the part of the library taken into multiplayer and single-player skirmish matches. Each library design is in or out of the deck.
  - The main-menu Designer shows the two side by side and moves designs between them by drag, a button and multi-select. A design out of the deck is kept, not retired or deleted.
  - Joining a match sends only the deck. `loadDesignsInto` retires own classes the set does not mention but spares unmentioned defaults, so a starter class taken out of the deck has to be sent as left out on purpose.
  - A design made or changed during a match is saved into the library and joins the deck. The in-match autosave **merges by name** and never drops library designs the match did not load (the match now always holds less than the library).
  - Migration: every design in today's saved set starts in the deck, so matches behave exactly as before until the player changes something. The design file gains a version and the deck flag; download and upload carry it.
- [x] (**done in code, not seen in a browser**) **Campaign designs**: one store per campaign (`wst-campaign-designs-<campaign id>`), loaded in every level of that campaign and filtered by each level's limits.
  - The store is the player's **campaign deck**. A level plays with: the starter classes the level allows (the **campaign defaults**), the level's own classes given to the player, and the campaign deck.
  - **The player chooses how to start** (decision 15): the briefing screen offers **Use the campaign's designs** (defaults only) or **Bring designs from my library**, which opens a picker of the library with each design marked as allowed by this mission's limits or not. The choice can be changed later from the Designer, in a mission or between missions. Bringing a design in copies it; the library keeps its own.
  - **Required classes** (decision 15): a level class can be marked `required` in the editor, for units the story needs. It is always available in that level whatever the player chose, and cannot be removed from the deck, retired or replaced by a design of the same name. Whether it can be changed is set by its `lock` (M3b).
  - In a campaign match the Designer's save has two targets: **Save for this campaign** (the default, and what the autosave does) and **Save to my library** (a copy; it joins the multiplayer deck only if the player adds it). Nothing is written to the library unless the player asks.
  - **Parking** (decision 16): a campaign design that a level's limits forbid is shown as "not available in this mission" with a **Move to my library** button, which takes it out of the campaign deck and keeps it in the library. It can be brought back in a later level that allows it.
  - **Level classes given to the player may be saved to the library** (decision 17), by the same two buttons, whatever their lock: a lock applies inside the campaign, and the library copy is an ordinary design the player may change. (A locked script is readable anyway, so the copy reveals nothing new.) **Classes of enemy, neutral and scripted factions are never exposed**: not listed in the Designer, their programs never sent, no way to copy them. The origin flag (M3b) still stops any level class reaching the library without the player asking.
  - A level class the player has reprogrammed (where its lock allows) is kept in the campaign store as their version of that class, and applied again in any level of the campaign that has a class of the same name and parts. Retry and later levels keep the player's work.
  - Campaign progress has a reset; offer "also clear my designs for this campaign" beside it.
- [x] (**done in code, not seen in a browser**) `DesignStore` (`client/src/designs.ts`) takes the store it reads and writes as a parameter (library with deck, or one campaign), in place of the fixed key.
- [x] (**done in code, not seen in a browser**) `STYLE.md`: the deck and the two save targets; the Manual gets a short section. The deck is seen by every player, so it gets a changelog entry when it ships; the campaign half stays unannounced while campaigns are dev-only.

**Done when:** tests show that an existing saved set migrates with every design in the deck and loads into a match as before; that a design out of the deck is not sent and is still in the library after a match; that a campaign match changes only the campaign store unless the player saves to the library; that a reprogrammed level class survives a retry and the next level; that a required class is present whichever start the player chose and cannot be removed; that an enemy or neutral class's program is never sent to the player and cannot be saved; and the deck, the start choice, both save targets and parking are checked in a browser.

### M3d: Pause while designing (single player)

- [x] In a single-player room (`Match.single`: skirmish and campaign) the game pauses while the Designer is open. Client message `designing` (on or off), sent from `Designer.toggle`; the server ignores it in any room with more than one human seat.
- [x] It is a quiet pause kind: the client shows a small "Game paused while you design" label inside the Designer, not the pause notice. Game time, bots and the mission director all stop.
- [x] Commands still apply while paused, so uploading a program or saving a design works at once; units reboot into it when time resumes.
- [x] The flag is cleared when the socket closes, and the client sends it again after a reconnect if the Designer is still open, so a dropped connection cannot leave the match stuck.
- [x] The Designer cannot be opened during a cutscene (input is locked), so the two pauses never overlap.
- [x] Players will notice this in Single Player, so it gets a changelog entry.

**Done when:** a server test shows the simulation tick does not advance between `designing` on and off in a solo room, and does advance in a two-player room; a dropped socket clears it; checked in a browser.

### M4: Play-test loop

- [x] **Test** button: post the in-memory document to a dev endpoint, which keeps it under a temporary id (memory only, a handful at most, expiring) and opens `?mode=campaign&test=<id>` in a new tab. The Dev Options work there as usual.
- [x] Test options: fog off; start from a chosen marker; fast-forward to a time. **Done 2026-11-17** (editor Test options drop-down; server `parseTestOptions`, `Match.fastForward`; not seen in a browser).
- [x] Mission log in the dev panel (with M5b): triggers fired, calls run, script faults, objective changes. **Done 2026-11-17** (`missionLog` message, Dev Options Mission tab; not in the editor Test tab).

**Done when:** an unsaved edit is playable within a few seconds of pressing Test, and the editor tab still holds the document afterwards.

### M5a: Flow language per host (refactor, no behaviour change)

- [x] `FlowHost` gains `events` (the event table and its lookups) and `blocks`. `check.ts`, `compile.ts`, `config.ts`, `text.ts` and `blocks.ts` read them from the host; `isCustomEventName` takes the host's table.
- [x] The unit host carries today's `EVENTS` and `BLOCKS` unchanged. Event ids, compiled code and saved designs must not change. (Golden fingerprints of 53 built-in programs in `engine/test/flow-host-golden.test.ts` pass; toy host in `engine/test/flow-host.test.ts`.)
- [x] Client: `editor.ts` (autocomplete, hover, lint), `FlowDocument`, `GraphView` and the docs generators take a host parameter in place of importing `FLOW_HOST`, `UNIT_API`, `EVENTS` or `BLOCKS`. **Done 2026-11-17** (`completionOptions(host, constants, ...)`, `GraphHost.templates`, `hostDocs.ts`; `test/hosts.test.ts` holds a golden of the unit palette and every manual page taken before the change, and the per-host name lists).
- [x] A flag on `BuiltinSig` for blocking calls and its compile path (from Spike A). The unit host has no blocking calls.

**Done when:** a test compiles every starter class before and after and the outputs are identical; a toy host with one event and one call compiles and runs in a test; no unit name is reachable through the toy host; the perf tests are unchanged.

### M5b: Mission runtime

- [x] **Triggers.** The mission script is one flow document; each handler is a trigger with a name, an event block and a body. Per trigger: `enabled` at start and `once` or `repeat`, kept as a mask in the director and applied with the existing `accept` filter on `raise`. Mission state is ordinary program variables (`let`). **Done 2026-11-16**: stored in `LevelDoc.triggers` as `{ script, triggers: [{name, enabled, once}], objectives }` (docs/level-format.md); the Nth handler is the Nth trigger.
- [x] `engine/src/mission/host.ts`: `MISSION_HOST` with its own events, calls and blocks. Per level it adds a constant for every named thing, checked at compile time: regions `R_…`, markers `MK_…`, paths `P_…`, named objects `U_…`, factions `F_…`, triggers `T_…`, classes `C_…`, strings `S_…`, objectives `O_…`. **Done 2026-11-16**: constants `R_ MK_ P_ U_ F_ T_ C_ S_ O_` + capitals with non-alphanumeric runs as `_`; clashes rejected.
- [x] `MissionDirector` (`engine/src/mission/director.ts`): one `FlowState` with its own cycle budget, a queue large enough for the level, and no memory or CPU parts. `Match` calls `director.step()` after `sim.step()` and before `commit()`, so it can read the tick's `sim.events`. A dropped event or continuation is a fault reported in the mission log, never silent. **Done 2026-11-16** (`MissionDirector`; the server steps it and sends `missionState`; scene clock is a plain step counter; no scene pause yet).
- [x] Events, first slice: `Start`, `Every`, `Timer`, `Entered` / `Left` (region, faction, unit kind), `Destroyed` (named object, class or faction), `Built`, `Held` (matter or unit count passes a threshold). **Later events done 2026-11-17** (`Produced`, `Damaged`, `ObjectiveDone`, `PlayerChoice`; no choice prompt in the client). **Done 2026-11-16** (`Start Every Timer Entered Left Destroyed Built Held`; `Built` and `Destroyed` read `Simulation.finishedSites` and `.deaths`).
  - `Destroyed` reads `SimEvent.Death`; `Built` needs a small hook where a site finishes.
  - Region events track membership only for regions a trigger watches, through the spatial grid, every few ticks (Challenge 7).
- [x] Calls, first slice: **Done 2026-11-16** (all listed calls; the "(later)" ones are not built).
  - World: `spawn(class, faction, marker, count)`, `remove(name)`, `give(faction, matter)`, `field(marker, amount)`, `weather(sky, intensity)`, built on the `game/dev.ts` helpers.
  - Units, the player's included: `order(name, MOVE | ATTACK | …, marker)`, issued through the same path as a player's order for that owner, so existing unit programs obey it with no change to the unit language; `setOwner`, `setHp`, `setEnergy`, `hold(name, on)` (the unit's own program is suspended while held).
  - **Immunity** (decision 10): `immune(faction | ALL, on)`, a global toggle usable in or out of a scene. While on, nothing that faction owns loses hit points or modules; the check sits in `Simulation.damage`, the one place hits land. The spec must say what it does not cover (a unit over a void, decay from no energy). It is never switched on automatically: a `RUNNING` scene that needs it calls it, and `endCutscene()` does not clear it. `immuneNow(faction)` reads it.
  - Queries: `count(faction, class, region)`, `alive(name)`, `inRegion(name, region)`, `pool(faction)`, `time()`.
  - Mission flow: `objective(O_…, SHOWN | DONE | FAILED | HIDDEN)`, `win()`, `lose()`, `enable(T_…)`, `disable(T_…)`, `after(ticks, id)`.
  - **Later calls done 2026-11-17**: `drop`, `terrain`, `explode`, `fire`, `stun`, `breakModule`, `repair`, `setModule`, `patrol`, `aiAttack`, `aiPace`, `aiOn` / `aiOff` (see PROGRESS; `explode` has no visual yet).
- [x] **Blocking calls** (from Spike A): `wait(ticks)` and the cue calls (`say`, `camera`, `fade`) suspend the trigger and resume it at the next statement, so a scene reads top to bottom. Other triggers keep running meanwhile. **Done 2026-11-17** (`say(S_KEY, ticks?)`, `camera(MK_X, zoom, ticks)`, `fade(ON | OFF, ticks)`; `camera` and `fade` need a scene).
- [x] **Cutscenes** (**done 2026-11-17**, in the director: one scene at a time, owned by the trigger that started it; a scene ends on `endCutscene()`, when its trigger faults, or after 6000 ticks): `cutscene()` pauses the world; `cutscene(RUNNING)` does not; `endCutscene()` ends either.
  - The director counts its own **scene clock**, one per server tick whether or not the world steps. Blocking calls wait on that clock; `Every`, `Timer` and `time()` use world ticks.
  - While a scene pauses the world, `Match` skips the bots and `sim.step()` but still steps the director. World calls made in the scene still apply and are sent (commands already work while paused).
  - It is a new pause kind, so the client shows the scene, not the pause notice. A dev pause or a real pause stops the director too.
  - **Skip**: the director marks the scene as skipping; every blocking call returns at once and cues are not sent, but world calls still run, so the world ends up as if the scene had been watched.
- [x] Victory and defeat: the presets are built-in triggers; `script` leaves it to `win()` and `lose()`. `Match.checkVictory` asks the director first. **Done 2026-11-16** (`missionResult`, `endsByScript` in `server/src/levelMatch.ts`; the presets are not built-in triggers: `script` simply defers to `win()`/`lose()`).
- [x] Dev tools (AGENTS rule 9): a Mission tab in Dev Options to fire a trigger by name, set an objective, switch immunity for a faction or everyone, and skip or end a scene; covered in `server/test/dev.test.ts`. **Done 2026-11-17**: DevCommands `missionFire`, `missionObjective`, `missionImmune`, `missionScene` (skip, end) and their server tests; the Dev Options Mission tab (not seen in a browser; trigger names reach it in `missionState.triggers`, sent only by a server with dev tools).

**Done when:** `engine/test/mission.test.ts` covers each event and call headless; a scripted level run twice gives identical state, with and without a pausing scene; an endless loop faults the trigger and the match goes on; a mission case is in `perf.test.ts`; First Steps' three objectives complete and the level is won by triggers alone.

### M6: Triggers inside the editor

- [x] **Triggers** tab: a list on the left (name, event, enabled at start, once or repeat; add, duplicate, reorder, delete) and the selected trigger's body on the right. Text view first; the graph view second, which costs little once M5a is done because both views take a host. **Done in code 2026-11-17** (both views; the script is one editor, the list's selection puts the cursor at that trigger).
- [x] Each editor instance is created with one host and shares nothing with the other, so the unit Designer and the trigger editor cannot offer each other's names.
- [x] Pick from the map: clicking a region, marker or object while editing inserts its constant; selecting a trigger highlights what it refers to.
- [x] **Strings** tab: dialogue lines with a speaker, keyed; warnings for unused and missing keys. Portrait id per line stored (done in code 2026-11-17); showing it in the dialogue box **(later)**.
- [x] Renaming a region, marker, object or string updates every trigger that uses it.
- [x] One problems list for compiler errors and level problems.
- [x] Mission API reference pages generated from the host's metadata, separate from the unit pages.

**Done when:** First Steps' triggers are written entirely in the editor; a test asserts that the autocomplete, graph palette and docs built for each host list only that host's names.

### M7: Narrative presentation

- [x] Protocol: `cue` (one per cue, with an id and a length in ticks) and `missionState` (objectives, overlays, scene on or off, pausing or not), resent whole on join so a refresh in mid-scene recovers. Client message `skipScene`, and `choice` **(later)**; both are ordinary commands applied at a tick. **Done 2026-11-17** except overlays and `choice`: `{ t: 'cue', cue }` (kinds `say`, `camera`, `fade`), `missionState.scene` and `.skipping`, `{ t: 'skipScene' }`; a joining client gets the scene and the cues on show (camera, black screen, rest of the line).
- [x] Objectives panel with states, and a short tick when one completes. **Done in code 2026-11-16 (M7a; not seen in a browser)**: `objectives.ts` (logic), `objectivesPanel.ts` (DOM), rebuilt only on `missionState`.
- [x] Dialogue box: speaker, typed-out text (instant with Reduce motion), click to advance. Advancing only shortens what is shown: line lengths are fixed in ticks on the server (Challenge 8). **Done in code 2026-11-17, not seen in a browser** (`sceneView.ts`).
- [x] Camera cues: pan and zoom to a marker, follow a unit, using the renderer's camera easing; cuts in place of moves with Reduce motion. Player panning is off while a scene holds the camera. Camera along a path **(later)**. **Done in code 2026-11-17 for a marker** (`Renderer.sceneCamera`: smoothstep ease over the cue's length, view restored when the scene ends); follow-a-unit is left.
- [x] Scene mode: letterbox bars, UI hidden, input locked, **Skip** on Esc. **Done in code 2026-11-17, not seen in a browser.**
- [x] **Point of interest markers (2026-11-17, done in code, not seen in a browser)**: `poi`, `poiRegion`, `movePoi`, `clearPoi`, `poiShown` (cap 16); a bouncing triangle drawn above the fog; the server drops each one for good when the player's side first sees it (`missionState.pois`, so reconnects recover); static under Reduce motion. Left: a `Seen` event, an edge arrow for off-screen points, and an editor preview of POIs on the map **(later)**.
- [x] Map overlays: highlight a region, an arrow on a unit (ping is the POI); drawn in the point-of-interest layer with reused objects. **Done in code 2026-11-17, not seen in a browser** (`highlight`, `arrow`, `clearOverlay`, `missionState.overlays`).
- [x] Fade to and from black; title cards **(later)**. **Fade done in code 2026-11-17**; title cards are left.
- [x] Visual-only effect cues reusing the client's blasts, sparks and smoke; sound and music cues with new ids in `SOUND_EVENTS.md`. **Done in code 2026-11-17, not seen in a browser** (`effect`, `sound`, `music`, `musicClear`).
- [ ] Editor preview of one trigger's cues on the static map **(later)**.

**Done when:** First Steps opens with a pausing scene (camera move, two lines of dialogue), which can be watched or skipped with the same result; objectives tick off; reloading the page in mid-scene recovers; all of it respects Reduce motion.

### M8: Campaign authoring and removing Tiled

- [x] Campaign pane: create a campaign, order its levels, edit `campaign.json`, briefing editor with preview (done in code 2026-11-17).
- [ ] Rebuild the storyline levels in the editor and record every gap found.
- [x] **Delete `editor/`** and its scripts (decision 5), and update `campaigns/README.md`, `docs/game.md`, `docs/server.md`, `STYLE.md`, `TODO.md` (the Tiled check under "Campaign flow") and `PLAN.md`. No importer.
- [x] End-of-campaign screen, campaign music and briefing images (`PLAN.md` Campaigns item 5): done in code 2026-11-17 (campaign.json `epilogue`, `music`, `levels.<id>.image/music`; image route; `MusicPlayer.prefer`; campaign pane fields; tests), never seen in a browser.

### Later (out of scope)

- **Releasing the editor to players**: the file store is already the save path. What remains is dropping the dev gate for the editor (not for the dev store), an upload route for playing a downloaded level under stricter limits, and sharing.
- Co-op campaigns (more than one `player` faction), checkpoints and saving in mid-mission.
- Localisation of `strings`.

---

## 5. Challenges

1. **The renderer is built for a live server.** It draws from a `ClientState` that `main.ts` fills from socket messages, and that handler is a closure the editor cannot reuse. The plan is a second, small feed in the editor (terrain, blueprints, one full tick), not a second renderer. Spike B settles whether the renderer has hidden needs (a moving tick, a player id, a welcome). Seams in `renderer.ts` and `state.ts` must stay small: both are shared hot spots.

2. **An engine built around corners and mirrored maps.** `setUpPlayer`, `setUpAi` and `AiPlayer` assume a `Corner`; the AI scouts the four `CORNERS`. A bot faction needs a home tile and a list of enemy positions, and may need to adopt a base it did not build. The `scripted` faction kind avoids the AI altogether and is enough for First Steps, so AI work can follow.

3. **Keeping the two script kinds apart.** Events and blocks are global tables today. M5a moves them behind the host, which touches the code every unit program goes through; it must change no event id, compiled program or saved design. The gain is that separation holds by construction: with every compile, check, print, autocomplete and doc page taking a host, there is no shared list to filter. It is smaller than it sounds (about ten call sites plus the blocks table), but it is the one refactor here that can break existing players' programs, so it gets its own milestone and a before-and-after test.

4. **Triggers are not unit programs.** The VM works in integers, has no functions, and caps a handler at `COST.HANDLER_LIMIT` cycles. Today's long-running calls resume through nested outcome chains, which would make a ten-line scene ten levels deep; hence blocking calls (Spike A). Text is handled by string constants, not prose in the script. "For each unit in a region" must be a list source and a chain, as for units, never an open loop. A dropped continuation would silently cut a scene short, so the director must size its queue and report drops.

5. **A paused world cannot act.** With the default pausing scene nothing moves: a convoy cannot drive in while the camera watches. Scenes with motion must be `RUNNING`, and then the player's units can be attacked while input is locked. The author's tools are `hold` for what is on screen and `immune(…)` for a faction or everyone (decision 10). Because immunity is a plain toggle, a trigger that turns it on and never turns it off leaves a level that cannot be lost or won: the editor should warn about an `immune(…, ON)` with no matching `OFF`, and the mission log should show the current state. `immune` adds one check to `Simulation.damage`, a hot path, so it must be a single array read.

6. **The cue channel.** Cues must survive a reconnect (hence `missionState`), must not flood a client if a trigger misbehaves (cap cues per tick), and must not hang a client that lacks an asset. Fog matters too: a ping or camera move can reveal a place the player has not seen, which is sometimes the point, so it is the author's choice, but the editor should warn.

7. **Performance.** Region membership, "count units of X in R" and `Destroyed` filters could become units times regions per tick. Use the spatial grid, watch only regions a trigger names, check at an interval, cap regions per level, and add a mission case to `perf.test.ts`. Measure before and after; never loosen a budget.

8. **Determinism.** The director draws only from the simulation's `Rng`, iterates in a fixed order and never reads the wall clock. The simulation never waits on the client: a dialogue line has a fixed length in ticks, advancing only shortens what is shown, and a skip or a choice arrives as a command at a tick. The scene clock is counted in server ticks, so a run is reproducible from its commands.

9. **Saving from the browser.** The dev write endpoint must be unreachable in production, confined to `CAMPAIGNS_DIR`, size-capped and validated. Two editor tabs, or an agent editing the JSON, could overwrite each other: send the file's hash with a save and refuse a stale one. One serialiser for both stores means a downloaded level and a saved one are the same file.

10. **Shared hot spots and parallel agents.** The work touches `main.ts` (route), `lobby.ts` (menu button), `renderer.ts` (overlays, camera cues), `state.ts`, `match.ts` (factions, director, cues, scene pause), `protocol.ts`, `blueprint.ts` and `designs.ts` (origin flag, limits) and `style.css`. `simulation.ts` should need only the small `Built` hook, because the director is stepped by `Match`. Keep each of those edits small, put the bulk in the three new folders, and claim them in `AGENTS.md` "Active work" milestone by milestone.

11. **Format churn.** Level files will change often while the editor is built. Every document carries `version`, the engine migrates on load, the editor always saves the newest, and the "every file under `campaigns/` loads" test catches a change that breaks a level.

12. **Editor speed on big maps.** A 192x192 map is 36,864 cells, and liquid outlines are rebuilt whole on each terrain change. Rebuilding the local simulation after every edit is the simple design; Spike B measures it. If it is too slow, patch more kinds of edit in place, and throttle outline rebuilds while a stroke is in progress. The ghost preview needs a footprint test per mouse move that allocates nothing.

13. **Bundling.** The editor must be absent from production builds (dynamic import behind `__WST_DEV_TOOLS__`, Dockerfile grep). The mission runtime ships, because campaign levels need it, so the engine side must hold no editor code. Keep the dev store apart from the file store so the editor can ship later without it.

14. **Trust.** Level files are the developer's own today, but a downloadable format will be shared. Treat a level as untrusted from the start: bounded sizes, bounded trigger cost, no call that can stall or crash a match, and embedded class programs compiled and metered like any other.

15. **Level classes and limits against the design system.** Three existing behaviours fight this feature, all confirmed in the code. The client saves every class the player owns in the match, so a player-usable level class would be saved as theirs. Restoring a saved session retires own classes the saved set does not mention, so it would retire level classes on joining. And the autosave replaces the saved set with what the match holds, so a level that withholds forbidden designs would **delete them from the player's saved designs**. M3b's origin flag covers the first two. The third is data loss for a player: M3b switches the autosave off in campaign matches, and M3c removes the cause by giving campaigns a store of their own.

16. **Splitting the saved designs** (M3c). The single saved set becomes a library, a deck and per-campaign stores. Risks: every existing player's designs pass through the migration, so it must be lossless and tested against real saved files of each past format; the in-match autosave changes from "replace the set" to "merge by name", and a mistake there loses designs silently; the same name can now exist in the library and in a campaign store with different contents, so every copy between them needs a clear rule for a clash (ask, never overwrite quietly); the player's version of a level class must be dropped, not misapplied, when a level's class of that name has different parts; and `localStorage` is small and shared, so cap each store and say so when a save does not fit. The deck is player-facing in every build, unlike the rest of this plan.

---

## 6. Decisions (user, 2026-11-16)

1. **Cutscenes pause the game by default**; a trigger can choose to leave it running.
2. **No co-op campaigns for now.** One `player` faction per level; the format should not rule out more later.
3. **Triggers** are event-based mini scripts that can affect the game world, including the player's units. They are a **distinct script kind**: the trigger editor and the unit Designer must never offer each other's calls.
4. **Saving**: straight into `campaigns/` in dev mode, plus Download and Open file from the start, for a public editor later.
5. **Tiled** goes: it was never used for a real map. Delete `editor/` once the terrain tools are in.
6. **Player designs in campaigns** are allowed within **per-level part limits**, which also decide which of the player's own classes can be used in that mission.
7. **Testbed**: `tutorial/01-first-steps`. An exact copy is not needed.
8. A mostly **click and drag** interface with a **palette** that places terrain, units and buildings for any faction, the player included.
9. **Embedded designs** for campaign-only units and buildings, which never end up in players' designs.

10. **Immunity** is optional and general: a global toggle that triggers can set for a faction or for everyone, in or out of a scene. A running scene is not protected unless a trigger asks.
11. **Faction colours** are set by the level.
12. **Level classes the player may produce can be reprogrammed at will**, provided the level's limits allow the player every part in them.

13. **Campaign designs and the deck**: in a campaign the Designer can save a design for that campaign or to the player's multiplayer designs, and the Designer lets players move designs in and out of a **deck** for multiplayer (M3c).
14. **Single player pauses while the Designer is open** (M3d).

15. **Starting a campaign**: the player chooses between the campaign's default designs and bringing designs from their library into the campaign deck. Units the story needs are **required**: locked in and always available in that level.
16. **The deck is for organising only**, with no new size limit. A design a campaign does not allow can be parked back in the library.
17. **Level designs given to the player may be saved to their library** if they choose (this refines decision 9, which still holds for anything automatic). Designs of enemy and neutral units are never exposed to the player.
18. **The Designer pause applies to all single player**, skirmish and campaign.
19. **Lock states** for level designs given to the player: unlocked, locked design, locked script, or both. This replaces the parts-based rule in decision 12: the player may reprogram a level design at will unless the level locks its script.

No questions are open.

---

## 7. Testbed: First Steps

The first end-to-end goal is to rebuild `campaigns/tutorial/maps/01-first-steps.json` in the editor and play it. Today it is a generated 48x48 open map (seed 101) against the standard bot, and its three objectives exist only as briefing text.

| Stage | First Steps at that point |
|---|---|
| 1 (M1) | Migrated to v2 and plays as before; a hand edit moves a field |
| 2 (M2, M3) | Terrain generated and touched up in the editor; player drop; a `scripted` "training drone" faction with a few placed turrets and units; regions round the fields and the drone camp |
| 3 (M4) | Played from the editor with one click |
| 4 (M5, M6) | Three objectives by trigger: `Held` matter passes a threshold (harvest), `Built` (raise a structure), `Destroyed` the drone faction (win). A timer trigger sends the drones' first probe after the player's first building |
| 5 (M3b, M3c) | The drones use an embedded "Training Drone" class that never reaches the player's designs. Limits: light chassis, light gun, cargo bay and build arm only. A design the player makes here is saved for the Tutorial campaign and is there again in level 2; their library and deck are untouched |
| 6 (M7) | A pausing opening scene (camera from the drop site to the fields, two lines from the instructor), objectives ticking off in the panel, a ping on the first field, a closing line before victory |

**Gaps found (2026-11-17, rebuilding stages 2, 4, 5 and 6 headless with `scripts/build-first-steps.mjs`; tests in `server/test/firstSteps.test.ts`; never played in a browser).**

1. **FIXED 2026-11-17 (`Built { starter: 0 }`; First Steps uses it):** **`Built` cannot tell the player's own buildings from the drop's starter queue.** The Builder raises the starter base (pads, solar, wind, pylon) as sites and each one fires `Built` for the player, so "Build at least one new structure" would complete by itself. Worked around with two `Built` triggers filtered to classes the starter base never contains (Resource Silo, Light Factory) and a `let` guard; "any new structure" is not expressible. Wanted: `Built` ignoring the starter queue, or a filter that excludes classes.
2. **FIXED 2026-11-17 (`Landed` event, and `Held { what: HARVESTED }` counts matter taken from fields; the levels' hand-tuned 1200 threshold can move to it, see PROGRESS.md):** **`Held` matter fires on the pod landing.** The pod lands with 1080 matter, then the base spends it to about 500; a threshold under 1080 completes "harvest" at tick 31. The threshold (1200) is hand-tuned to those numbers and breaks if the starter base cost changes. Wanted: a harvested-since-start measure, or a `Landed` / `Deployed` event so a trigger can arm after the drop.
3. **PARTLY FIXED 2026-11-17 (a level class's `program` may now be text as well as stored JSON; `order()` on a unit with no program writes a mission-log line; the editor still needs a starter-program picker):** **A class with no program ignores `order()`**, and `order()` still returns 1 (accepted). The Training Drone needs the starter fighter program, and a level class's `program` is the stored JSON form, not text (text gives "The program is not valid JSON" and the class is built with none). The build script imports `FIGHTER_PROGRAM`; the editor must offer starter programs and a text-to-stored conversion for level classes.
4. **FIXED 2026-11-17 (`hint(S_KEY, ticks)`; First Steps warns before the probe):** **No non-scene message.** The probe launch has no warning line: `say()` needs a cutscene (even `cutscene(RUNNING)` puts up bars and locks input). Wanted: a toast / hint call and a log line for the player, like `hint(S_KEY)`.
5. **FIXED 2026-11-17 (First Steps starts its scene on `Landed`; headless test checks the pod has landed; still not seen in a browser):** **Opening scene against the drop-in.** `Start` runs before the pod lands (tick 30), so the pausing scene freezes the pod mid-air and the instructor talks over the drop-in's own bars and camera. Not played; needs a look. Wanted: a drop-landed event, or the scene starting after the drop.
6. **FIXED 2026-11-17 (the ping is on a new East_Field marker out of sight of the landing; tested headless):** **A point of interest at the first field vanishes at once.** The player sees the home field (the starter base's own field) at tick 35, so the ping is dropped for good before the player can use it. The ping is better on a field out of sight, or raised after landing; there is no `Seen` event or timer-free way to choose.
7. **Part limits cannot say "only".** The limit lists must also carry the parts every unit needs (CPU, motor, sensor), so "light chassis, light gun, cargo bay and build arm only" is `chassis.light` plus those six module ids. Stage 5's "saved for the Tutorial campaign and there again in level 2" (M3c) was not exercised here.
8. **Authoring friction.** The level is generated by `scripts/build-first-steps.mjs` (no browser): constants (`F_TRAINING_DRONES`, `C_RESOURCE_SILO`) must be known before writing the script; the trigger list must be kept in step with the order of `on(...)` by hand; the Held threshold, region and marker coordinates came from reading the file, not from the map. Editing the written file in the editor later will keep the script as text only.
9. **Not covered by the host.** No call to move the camera outside a scene, no objective on screen for a count of kills, no way to name a faction's whole camp as one `Destroyed` target besides `count(F_X, ANY, ANY)` in the handler.

**Gaps found (2026-11-17, rebuilding Making a Stand, the Gauntlet and a new bonus level, Relay Run, headless with `scripts/build-tutorial-levels.mjs`; tests `makingAStand.test.ts`, `relayRun.test.ts`, `theGauntlet.test.ts`; never played in a browser).**

10. **STILL OPEN (needs the campaign loader, menu and progress changes; `objectiveState` removes the shadow variable, not the `next()` pair):** **A bonus level is a campaign-order problem.** The only way to make a level optional is to list it in `maps` and have the earlier level skip it with `next(L_X)`, so Making a Stand must call `next(L_03_THE_GAUNTLET)` in `Start` and switch to `next(L_02A_RELAY_RUN)` on the optional objective; a level that forgot the first call would walk into the bonus. Wanted: an `optional` flag on a level in `campaign.json` (skipped by the default order, reachable only by `next`), and a campaign pane note for it.
11. **FIXED 2026-11-17 (`objectiveState(O_X)`):** **A script cannot read an objective's state.** The optional "five harvesters" objective needed a shadow variable (`expanded`) so the win trigger can say which closing line to show; `objective()` is write-only. Wanted: a query `objectiveState(O_X)`.
12. **FIXED 2026-11-17 (`spawn(C, F, MK, n, group)` plus `orderGroup`, `holdGroup`, `removeGroup`, `groupSize`, `groupIn`; 8 groups of at most 32 units):** **Scripted waves are anonymous.** `spawn(C_X, F_Y, MK_Z, n)` returns a count and gives the new units no name, so they cannot be given an `order()`; the wave works only because `aiAttack(F, MK)` sends the faction's idle fighters (which needs a `bot` faction). A `scripted` faction cannot receive a spawned wave that attacks, except through named units from the start.
13. **PARTLY FIXED 2026-11-17 (`U_HQ` and `U_BUILDER` name them for scripts: `Destroyed { unit: U_HQ }`, `alive`, `arrow`; the `destroy-named` preset still names placed objects only):** **No name for the player's own HQ, so no `destroy-named` for it.** "Keep your headquarters standing" is a `Destroyed { class: C_HQ, faction: F_YOU }` trigger plus `lose()`, not a defeat preset; the preset only fits a placed player building (the Gauntlet's Ridge Beacon, a Power Pylon placed for the player). With a `destroy-named` defeat the elimination loss no longer applies, which is fine here only because the beacon is the player's last thing to lose.
14. **FIXED 2026-11-17 (the objectives panel shows the clock, `missionState.clock`, and `timeLeft()` reads it; not seen in a browser):** **`survive` as a defeat shows no clock.** Relay Run's eight-minute limit is a preset, so the player sees no countdown and a trigger cannot read the time left; the two-minute warning is an `after(3000, 1)` kept in step with `seconds: 480` by hand. Wanted: a `timeLeft()` query or a clock on the objectives panel for a `survive` rule.
15. **Part limits and level classes.** Making a Stand's limits had to list the whole kit by hand again (eleven module ids) to add armour and the cannon; "the starter kit plus armour plate" is not expressible. The ready-made Bulwark armoured fighter needs a Vehicle Factory (medium hulls); nothing in the level says so or checks the player can get one, and building it was not exercised in a headless run.
16. **FIXED 2026-11-17 (`Built { region }`):** **`Built` cannot say where.** "A Laser Turret beside a gap" is `Built { class, faction, starter: 0 }` followed by three `count(F_YOU, C_LASER_TURRET, R_X)` queries in the handler (a counting query, not the new building), so a turret that was already beside a gap would complete it. Wanted: a `region` setting on `Built`, or the new building's name as a parameter.
17. **FIXED 2026-11-17 (`aiNoAttack(F, ticks)` holds attack waves back while the economy runs):** **Grace periods are hand-made.** `aiOff` in `Start` and `aiOn` on a timer gives the beginner a quiet first two to three minutes, but the bot's whole economy stands still with it (it builds nothing), which flatters the player more than a slow first attack would; `aiPace` only stretches the wait between attacks. Wanted: a "do not attack before" setting on the bot faction.
18. **FIXED 2026-11-17 (`reach-region` takes `hold` seconds, set in the editor's level settings):** **Reach-region needs a mobile player unit.** An unopposed Scout crosses Relay Run in about ten seconds (105 ticks in the test), so the time limit hardly matters and the difficulty is the turrets; the preset has no "hold the zone for N seconds" variant.
19. **STILL OPEN (as are 7, 8, 9, 10 and 15: part-limit presets, the optional-level flag, a camera call outside scenes and an editor warning on script-rebuilt levels all need editor or campaign-menu work):** **Faction names are constants.** Renaming the opposition to "Training Drones" changed `F_...` and the player's saved progress is by level id so it was safe, but the editor's rename-updates-triggers did not apply because the level was rebuilt by script; nothing warned.

**Gaps found (2026-11-17, rebuilding the Digital Chaos storyline: Landfall, a new bonus Dead Relay, the Long Ridge, the Citadel and a new branch level Quiet Gate, headless with `scripts/build-storyline-levels.mjs`; tests `storyline.test.ts`; notes in `campaigns/storyline/NOTES.md`; never played in a browser).** Revisit the named levels when the other agent's mission-call branch (objective state reads, named spawn handles, `Built` region filter, HQ naming, survive clock, harvested-since-start) lands.

20. **Levels cannot carry anything forward.** A branch only chooses the next level; the bonus level (01a) cannot hand the player a unit, matter or a design for 02, so its reward is story only. Wanted: a campaign-level flag or a carried-over class/design set.
21. **A speaker table needs portrait files.** `speakers` maps a name to a portrait and an empty table is dropped, so with no portraits the speaker is named on each string and in `[say Name]` blocks instead (CRT fallback shows). Revisit when portraits exist.
22. **No music or briefing images.** `music(S_X)` and the `music` / `levels` fields of `campaign.json` need a track id and the music folder is distributed separately, so no level plays a cue and the manifest has none. Revisit with the music manifest.
23. **Scripted waves still need a `bot` faction for orders (same as gap 12).** 01, 01a, 02 and 03 use `spawn` + `aiAttack` on a bot; the Quiet Gate's sentries are placed and `patrol`led. Revisit 01a (Static Swarm), 02 (Rival) and 03 (Fragment) when named spawn handles land, so a wave can be ordered without waking the whole AI.
24. **Harvest and survive are hand-made again (gaps 2 and 14).** 01 Landfall counts `Held UNITS` harvesters instead of "harvested since start"; 01a Dead Relay ticks its objective from an `Every` trigger with `time() >= 2390` kept in step with `survive: 240` by hand, and its "one minute left" timer likewise. Revisit both with harvested-since-start and the survive clock.
25. **Shadow variables for objective state (gap 11).** 01 (`signalled`), 02 (`asked`, `spared`), 03 (`core`, `finished`) and 03a (`quiet`) track what an objective already says. Revisit with objective state reads.
26. **`win()` waits for a closing cutscene.** A `say` before `win()` delays the end by the line's length (`cutscene(RUNNING)`), so a test must run a few hundred ticks; and a player who is killed during the line still wins. Wanted: `win()` that lets the scene finish, or a flag saying the closing line is the last thing.
27. **No "seen by sentries" event.** 03a's stealth objective is only "destroy no sentry"; a sentry that spots the player and gives chase does not count. Wanted: a sight or alert event on a faction.
28. **Part limits cannot say "only" or "plus" (gaps 7 and 15)**: 02 and 03a list the kit by hand again.
29. **Ask has no default or timeout.** The 02 and 03 prompts wait for the player (the level plays on meanwhile in 02, so a player who ignores it fights on, which is intended; in 03 the level stays at the prompt). Wanted: a default choice after N seconds.


---

## 8. What the review changed (2026-11-16)

Checked against the code, then corrected:

- **Director placement**: bots are stepped by `Match`, not inside `Simulation.step`, so the director follows that pattern. This keeps `simulation.ts` almost untouched.
- **Waiting in scripts**: the existing mechanism is nested outcome chains, not straight-line code as the earlier draft implied. Added blocking calls, with Spike A to prove them before M5 depends on them.
- **Event refactor**: smaller than stated (about ten call sites in four files, not seven files), but it must also cover the global blocks table, which the earlier draft missed. Split out as M5a with its own test.
- **Design system collisions**: found three concrete ones, including an autosave that would delete a player's saved designs in a level with limits. M3b now names the functions to change.
- **Part limits**: one enforcement point (`BlueprintRegistry.define`) replaces several.
- **Scripted orders**: issued as the owner's own orders, which removes a planned change to the unit language (a new task flag) and keeps the two script kinds further apart.
- **Mission state**: ordinary script variables replace a planned `flag(i)` call; trigger enable and disable use the existing event filter.
- **Level files are fully explicit**: no `generate` section at run time, and migration writes out what the old path built. A level no longer changes when the generator does.
- **Editor view**: rebuild from the document after each edit, patching only terrain, so undo and every tool share one path. Spike B measures it.
- **Replay**: there is no replay system; the earlier draft's "replay must record scene ticks" is now a plain determinism rule.
- **Scene pause**: needs its own pause kind (today's pause sends reason text to the client), and a paused world cannot show motion (new Challenge 5).

Restructured:

- An explicit build order (section 3) so something plays at every stage, with First Steps tracked stage by stage.
- A **Done when** test on every milestone, and **(later)** tags on everything First Steps does not need (stamp tool, polygons, portraits, camera paths, choices, count caps, campaign-wide limits, effect and music cues).
- Dev tools for the mission system (AGENTS rule 9), and rename-updates-triggers in the editor, were missing and are added.
