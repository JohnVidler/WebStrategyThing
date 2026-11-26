# Level editor plan

A built-in level editor for authoring campaign missions: terrain, placed objects, regions, mission scripts (triggers), objectives and narrative presentation (dialogue, camera moves, overlays, effects). It replaces the Tiled workflow in `editor/`.

Written 2026-11-16; revised the same day with the user's decisions (section 6, nineteen so far) and after a review against the code (section 8 lists what that review changed). Nothing here is built yet.

## 0. Status and how to resume

Implementation started 2026-11-16. One coordinating session hands each work package to a Sonnet subagent; nothing is committed (the user commits). **To resume after a stop:** read this table, then the newest `PROGRESS.md` entries that start with "Level editor", then `git status` for files under the folders named here. A package marked *in progress* may be half done: its checkboxes in section 4 and its `PROGRESS.md` entry say how far it got. Re-run `npm run typecheck` and the package's own tests before building on it.

| Package | Scope | State |
|---|---|---|
| M1a | Engine: `engine/src/level/` (types, parse, serialise, build), `docs/level-format.md`, tests | **done 2026-11-16** (typecheck clean, `level.test.ts` 11 cases; not yet used by the server). Notes for later packages: `LevelDoc` has a top-level `seed`; slot 0 is neutral, other slots map to the same owner id unless `options.owners` says otherwise; `ownerColour` (`renderer.ts`) is a pure function of owner id, so level colours need a per-owner override it consults; run vitest from PowerShell, not Git Bash |
| M5a | Engine: flow events and blocks per host, blocking calls (Spike A), tests. Client host parameters (text editor, graph, docs) | **done 2026-11-16 (engine half), 2026-11-24 (client half)** (engine half; typecheck clean; golden test over 53 built-in programs unchanged; `flow-host.test.ts` 16 cases). Notes for M5b: `FlowHost.events` / `.blocks` built with `makeEventTable(defs, custom)` and `makeBlockTable`; the mission host uses `custom: false` (coordinator's decision: triggers do not invent events, and unit event names are then rejected) and event ids above 14 (the runtime hard-codes unit ids 1 to 14); a blocking call is `blocking: true` on its `BuiltinSig`, reads `fs.blockToken`, and the host resumes it with `resumeBlocked(fs, token, result)` (false means not resumed: retry) or drops it with `cancelBlocked`; at most 32 suspended handlers per program. **Never regenerate `engine/test/fixtures/flow-host-golden.ts`** |
| M1b | Server loads v2 levels, `Match` factions from the level, migration of the six levels, `AiPlayer` home tile | **done 2026-11-16** (typecheck clean, server tests 121 pass; not seen in a browser). All six levels are v2 and the v1 reader is gone; the v1 originals (three had uncommitted edits) are kept in `scripts/v1-level-backup/`. Notes: `server/src/levelMatch.ts` sets a campaign room up from the level, with small hooks in `match.ts` (`levelRoom`, `levelBots`); `adoptAi(sim, owner, {home, enemies}, pace, level)` starts a bot away from the corners; `defineClassOnce` stops duplicate classes; migrated bots are `start: none` with their base as placed objects; the human always drops top-left and the bot is bottom-right (the old server picked corners at random); victory: the human wins when every `bot` or `scripted` faction that ever had forces has none. Faction colours are not applied on the client yet (hook: `ownerColour` in `renderer.ts`) |
| M2a | Client only: Spike B, editor shell in `client/src/leveleditor/`, entry buttons, file store (Download / Open file) and draft, terrain palette and tools, undo | **done in code 2026-11-16 (editor shell, palette, terrain tools, undo, files, briefing, problems; typecheck clean, `leveleditor.test.ts` 24 cases; never seen in a browser; per-level Edit buttons and named levels wait for M2b)**; earlier note: first pass stopped 2026-11-16 for budget (typecheck clean; only `leveleditor-feed.test.ts`, 4 cases, was run). Done: Spike B (the unchanged renderer works from a `ClientState` fed by `leveleditor/feed.ts`; a full rebuild of 192x192 with 200+ objects is about 4 ms; no edits to shared client files) and the logic modules `feed.ts`, `doc.ts`, `terrainTools.ts`, `history.ts`, `draft.ts`, `store.ts`, `problems.ts` (all but the feed untested). **Left: the whole visible editor** (DOM shell, CSS, palette, entry buttons on the menu and Campaigns screen, `?editor`), a `Renderer.destroy()` seam, the Dockerfile marker string, the `STYLE.md` section, tests for the tools, undo, resize, generate and problems, and fields/features from Generate. Nothing is reachable from the menu yet. Nothing was seen in a browser |
| M2b | Dev server store (list, read, write levels in `campaigns/`), per-level Edit buttons, Save into the repo | **done in code 2026-11-16 (endpoints and store tested; editor dialogs and Edit buttons never seen in a browser)** |
| M3 | Placing objects, factions, regions, markers | **done in code 2026-11-16** (client only: `leveleditor/mapTool.ts`, `panels.ts`, `overlayDraw.ts`, `scatter.ts`, palette sections, two small seams in `renderer.ts`; typecheck clean, `leveleditor-place.test.ts` 19 cases + `leveleditor-objects.test.ts`; **never seen in a browser**, see TODO.md; left over: art thumbnails, dragging a region's edges, nudging with arrow keys) |
| M4 | Play-test loop | **done in code 2026-11-24** (dev endpoint `server/src/devPlaytest.ts`, Test button and dialog in the editor, fog-off option; server and client tests pass; never seen in a browser, see TODO.md; start-from-marker, fast-forward and the mission log are left) |
| M5b | Mission runtime: director, triggers, objectives, win and lose | **later events (`ObjectiveDone`, `Produced`, `Damaged`), calls (`drop`, `explode`, `stun`, `breakModule`, `repair`, `aiOn`/`aiOff`), runtime text and `lookup`/`strEq`/`strLen`/`substr`/`indexOf`, and the dev mission log done 2026-11-26 (not seen in a browser); open: `patrol`, `aiPace`, `aiAttack`, `PlayerChoice`, `terrain`, `fire`, `setModule`**; first slice done 2026-11-16 (engine and server; headless tests; no client UI; cutscenes, cues and the Dev Options Mission tab are left; see its PROGRESS entry) |
| M6 | Triggers tab, strings tab, client host parameters | **Triggers tab done in code 2026-11-24** (`leveleditor/triggers.ts`, `triggersPanel.ts`; typecheck clean, `level-triggers.test.ts` 24 cases; never seen in a browser). Strings tab and host parameters done earlier. Left: no class rename (classes are made in the Designer), no warning for cues that reveal fogged ground, and First Steps' triggers have not yet been rewritten entirely in the editor (the M6 done-when). The names-per-host test is `hostEditors.test.ts` |
| M3b | Level classes, locks, part limits | **engine, server, in-match client and the editor tab done in code 2026-11-24** (typecheck clean; `level-classes.test.ts` 5, `server/test/levelClasses.test.ts` 14, `client/test/level-designs.test.ts` 5; the Designer badges, hidden controls and read-only program never seen in a browser). The editor's Level rules tab lists the classes, opens the Designer on them (New and Edit) and sets owners, producible, required, lock and the part limits, with the warning that an unlocked class uses a part outside the limits (`rules.ts`, `rulesPanel.ts`, `levelDesigner.ts`; `level-rules.test.ts` 17; the tab and the Designer opened from it never seen in a browser). Count caps and campaign-wide defaults stay "later" |
| M3c | Library, deck, campaign designs | **done in code 2026-11-26** (data layer, deck UI, campaign store, briefing start choice and picker, save targets, parking, level-class keeper, progress reset; typecheck clean, new tests pass; never seen in a browser, see TODO.md; "Use the campaign's designs" is not a stored choice) |
| M3d | Pause while designing | **done in code 2026-11-24** (message, server hold, label, reconnect resend, changelog; server tests pass; not seen in a browser, see TODO.md; the cutscene guard is a hook only, `DesignerActions.blocked`, until M7b) |
| M7a | In-match objectives panel (`missionState`), Dev Options Mission tab | **done in code 2026-11-16** (objectives panel top left of the playfield, Dev Options Mission tab, trigger names sent to dev servers only; unit and server tests; not seen in a browser, see TODO.md; `client/src/objectives.ts`, `objectivesPanel.ts`, `main.ts`, `style.css`, `devTools.ts`, small edits to `match.ts` / `protocol.ts`) |
| M7b | Cutscenes and cues: `cutscene`, `say`, `camera`, skip, scene pause (engine, server and client) | **done in code 2026-11-24** (engine, server, client, Dev Options skip/end, First Steps reworked; engine 30 mission tests, server and client tests pass; not seen in a browser, see TODO.md; sound, music and effect cues, camera along a path and the editor preview are left, as marked **(later)**) |
| M3f | Right-click menus and property dialogs for every map entity | **done in code 2026-11-24** (client only: `contextMenu.ts`, `itemEdits.ts`, `dialog.ts`, `propertyDialogs.ts`, `menuActions.ts`; typecheck clean, `leveleditor-menus.test.ts` 20 cases; **never seen in a browser**, see TODO.md; not edited because the format does not store them: facing, cargo kind, region colour or label switch, closed paths; a class's program is edited in the Designer, which the dialog opens) |
| Next up | Rebuild the six levels in the editor (a person, in a browser); then the browser checks in TODO.md | not started |
| M8 | Campaign pane, storyline rebuilt, Tiled deleted | **campaign pane, Tiled deleted and storyline audit done 2026-11-26** (dev endpoints `GET /dev/campaigns`, `PUT /dev/campaigns/<id>`; `leveleditor/campaignPane.ts`; `server/test/levels-audit.test.ts`; never seen in a browser, see TODO.md); end-of-campaign screen, campaign music and briefing images done in code 2026-11-26 (never seen in a browser, see TODO.md); open: rebuilding the six levels in the editor (a person; gap list in PROGRESS.md) |

**Visibility:** dev builds only (`__WST_DEV_TOOLS__`, `devMode()` in `campaignMenu.ts`), like Campaigns today. No changelog entries until it goes live (`STYLE.md`, "Unfinished features"). The design still allows releasing it to players later.

**Naming:** call it the **level editor** in code and docs. `client/src/editor.ts` is already the program text editor and `editor/` is the Tiled kit, so new code goes in `packages/client/src/leveleditor/`, `packages/engine/src/level/` and `packages/engine/src/mission/`. Keeping to those folders also keeps edits out of the shared hot spots (Challenge 10).

**Testbed:** `campaigns/tutorial/maps/01-first-steps.json` is the first level to be rebuilt end to end (section 7).

---

## 1. Where we are

| Have | Where | What it means for the editor |
|---|---|---|
| Campaign folders and level JSON (briefing, `map` layout/seed or drawn `terrain`, `climate`, `victory: eliminate`, reserved `triggers`) | `campaigns/`, `server/src/campaign.ts` | The format to replace with a versioned one, with a migration |
| Tiled kit | `editor/` | Rock digits only: no liquids, no objects. Never used for a real map; to be deleted (decision 5) |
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
- [ ] Mission API list: events and calls with argument kinds and costs, in the shape of `UNIT_API` entries; the cue message and `missionState`.
- [x] **Spike A, flat waits** (decides M5b): prove that a call flagged as blocking can suspend the handler and resume it at the next statement by reusing `Op.Latent` and `enqueueContinuation`, including inside `if` and `while`. If it cannot, fall back to outcome chains with a `sequence` block. **Result: it works** (new `Op.Block`, built on the same pending-continuation queue; no outcome chains needed). See the M5a entry in `PROGRESS.md` for the limits.
- [ ] **Spike B, editor view** (decides M2): build a `Simulation` from a hand-written document, run it once through `encodeTick` (full) and `applyTick` into a `ClientState` set as a spectator with fog off, and draw it with the unchanged renderer. Measure a full rebuild on a 192x192 map with 300 objects. **Done in code and tests 2026-11-16 (feed.ts; median 3.9 ms for 192x192 with 300 objects; no renderer edits needed); not seen in a browser.
- [ ] Check two things: that `AiPlayer` adopts buildings it did not place itself, and how the client assigns colours to owners today, to find where a level's faction colours override it (decision 11).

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

- [ ] Entry, all only when `devMode()`: a **Level editor** button on the main menu; a **Level editor** button on the Campaigns screen (`campaignMenu.ts`), which opens the editor's level list (user, 2026-11-16); an **Edit** button beside each level on a campaign's page, which opens the editor on that level; and `?editor=<campaign>/<level>`. Loaded by a dynamic `import()` inside `if (__WST_DEV_TOOLS__)`; add a marker string to the Dockerfile grep. (not started) **Done in code 2026-11-16, including (M2b) the per-level Edit buttons on a campaign page and loading `?editor=<campaign>/<level>`**: `?editor` and `?editor=<campaign>/<level>` (the latter opens a new level with a note), buttons on the main menu and Campaigns screen; `main.ts` imports `leveleditor/editor.ts` dynamically inside `__WST_DEV_TOOLS__`; Dockerfile grep has `wst-level-editor-draft`. Not seen in a browser.
- [ ] `LevelStore` (`list`, `open`, `save`, `create`) with two stores: **File store and draft done (M2a); dev server store done in code 2026-11-16 (M2b: `devStore.ts`, `server/src/devLevels.ts`; `create` needs a campaign and id, so the editor uses `saveNew` through Save as).** (`store.ts`, `draft.ts`, tested.)
  - **Dev server store**: endpoints that exist only with `WST_DEV_TOOLS=1` and never under `NODE_ENV=production`. Ids checked against `CAMPAIGN_ID`, paths resolved inside `CAMPAIGNS_DIR` only, body size capped and rate-limited like the rooms endpoint, and a save is refused when the file changed since it was opened (Challenge 9).
  - **File store**: Download and Open file, through the engine parser and serialiser.
  - A `localStorage` draft autosaves either way.
- [x] Layout: map in the middle, **palette** on the left, inspector on the right, tabs along the top: **Map · Triggers · Strings · Briefing · Level rules · Test**. Follow `STYLE.md` and add a "Level editor" section to it. **Done in code 2026-11-16** (`editor.ts`, `editor.css`; only Map and Briefing do anything; STYLE.md has a Level editor section). Not seen in a browser.
- [ ] **Palette** in sections with thumbnails: Terrain (ground, rock 1-9, shallow water, deep water, lava, void), Resources, Features, Units, Buildings (starter classes plus the level's own, drawn with `art.ts`), Markup (region, marker, path). An **owner strip** of faction chips above it sets who placed units and buildings belong to. **Terrain section done; other sections are labelled empty placeholders with an owner strip placeholder (`palette.ts`); no thumbnails, plain swatches.**
- [ ] One mouse model for every palette item (**M2a: terrain only**: drag paints, a blue footprint ghost, middle-drag or Space+drag pans, wheel zooms; placing, selecting and the red invalid ghost are M3):
  - Click places one; drag paints terrain or places a row. A ghost shows the footprint, red where it cannot go.
  - Click selects; drag a box selects many; drag a selection moves it; Alt+drag duplicates; Delete removes; Esc or right-click drops the tool.
  - Middle-drag or Space+drag pans and the wheel zooms, as in the game.
- [x] View (from Spike B): a small feed that does what `main.ts`'s `welcome`, `blueprints` and tick handling do, into a `ClientState`. Rebuild the local simulation from the document after each edit; patch terrain strokes in place with `devPaintTerrain`'s cell list. **Done 2026-11-16**: the editor owns a `ClientState` + the unchanged `Renderer`; strokes patch cells in place (redraw throttled to 60 ms) and a release rebuilds from the document. No renderer edit was needed.
- [x] Terrain tools: brush with size, eraser, flood fill, rectangle, mirror (2-way and 4-way), and **generate from a layout and seed** (fills the document using the existing generator). Stamp (copy and paste a block), raise and lower, and layer toggles **(later)**. **Done 2026-11-16** (brush, eraser, fill, rectangle, mirror, generate; resizing the canvas was built and then removed on 2026-11-24 by the user's decision: pick the right size when creating the level; `terrainTools.ts` and `strokes.ts`, tested). Generate adds terrain only, no fields or features.
- [ ] **Brush feathering** (user, 2026-11-16; not started): a feather setting on the brush so painted rock falls away naturally towards the edge of the brush: the chosen height in the middle, stepping down to 1 at the rim (and the same for liquid depth, deepest in the middle). A feathered stroke never lowers rock that is already higher than what it would paint, so overlapping dabs build up one outcrop. The outline under the pointer shows the inner full-height area and the feathered rim. Works with mirror and undo like any stroke; tested in `leveleditor.test.ts`.
- [x] Undo and redo: a stack of document changes, one step per drag. **Done 2026-11-16** (`history.ts`, `session.ts`, tested; buttons and Ctrl+Z / Ctrl+Y).
- [x] Problems list, live (**reachability, build problems and parser warnings only; objects on rock, overlaps and regions wait for M3**): ground the player cannot reach from their start, objects on rock or liquid, overlapping footprints, regions outside the map. The server runs the same checks on load. **Done in the inspector 2026-11-16.**
- [ ] New, Open, Save, Save as, Download, Open file, with "unsaved changes" guards. **M2a done: New (size and layout), Open file, Download, draft restore, unsaved guard; M2b done in code: Open…, Save (Ctrl+S), Save as…, New campaign…, a 409 dialog (reload theirs, overwrite, cancel), drafts per level.**

**Done when:** a new 48x48 map can be generated, repainted with water and rock, saved, reloaded and comes back identical; undo returns every stroke; a production build contains no editor code.

### M3: Placing things

- [x] Factions panel: add, remove and edit factions (kind, colour, team, start, AI settings); each gets a chip in its colour on the owner strip, and the map draws its units in that colour. **Done in code 2026-11-16** (`panels.ts`; colours reach the renderer through `ownerColourOverrides` in `renderer.ts`, cached unit pictures are dropped by `Renderer.forgetUnitTextures()` when a colour or blueprint changes). Not seen in a browser.
- [x] Units and buildings: place, move, delete, multi-select, copy and paste, for any faction. Inspector: owner, hp, energy, cargo, name, "construction site". **Done in code 2026-11-16** (`mapTool.ts`, `panels.ts`; Select tool V, click, shift-click, box, drag, Alt+drag, Delete, Ctrl+C/V, Esc, right-click; red ghost from `Occupancy`). Palette entries are plain labelled swatches in the faction's colour, not `art.ts` thumbnails.
- [x] Resource fields with amounts; vents and scenery. **Done in code 2026-11-16** (palette Resources and Features, drag a row; Generate can scatter fields and features, `scatter.ts`).
- [x] Regions (drag out), markers (click), paths (click point by point): name, show and hide. Names are unique across the level and become trigger constants (M5b). **Done in code 2026-11-16** (drawn on the overlay; "Show regions, markers, paths" switch; Enter, double-click or right-click finishes a path; names unique, changed in the inspector). A region's edges cannot be dragged yet (use the inspector's x, y, w, h).

**Done when:** First Steps can be laid out entirely in the editor (player drop, fields, a scripted faction's turrets and units, two regions and a marker), saved, and plays through the Campaigns menu.

### M3e: Level settings (weather and other tunables)

**Editor controls done in code 2026-11-24** (Level rules tab; never seen in a browser).

Asked for by the user 2026-11-16. The level format already stores these (`climate`, `fog`, `seed`, `victory`, `defeat`) and the game obeys them, but no milestone gave them an editing screen. Not started.

- [x] A **Level settings** group on the Level rules tab (done 2026-11-24; "weights" are repeats in `skies`, 0 to 5 each; the two-ended sliders are two overlaid ranges):
  - **Weather** (`climate`): which skies may occur (dry, rain, storm, heat, dust, mist) with a weight each, how long a spell lasts, and the wind and sunlight ranges as two-ended sliders. A "natural sky" switch clears the whole section.
  - **Fog of war** on or off.
  - **Seed**, with a "new seed" button (it drives the weather order and lightning, not the terrain).
  - **Victory and defeat**: the preset and its parameter (survive: a time; destroy-named: a named object; reach-region: a region; script: left to the triggers), picked from the level's own names.
- [ ] A weather preview in the editor **(later)**: force the chosen sky on the editor's map, as Dev Options does in a match.
- [x] **New settings, wanted by the user (2026-11-16)**: **engine, server, format, client weather code and Dev Options done 2026-11-24 (headless tests; never seen in a browser); the editor controls for them are built too, see above** (pure helpers `setTimeOfDay`, `setLightRange`, `setStartSky`, `setUnitCap` in `engine/src/level/settings.ts` are ready for them; see the PROGRESS entry). Each needs a field in the level format (`docs/level-format.md`, parser, serialiser, tests), the game to obey it, and a control in this group:
  - **Starting time of day**, and whether the day and night cycle runs or stays fixed at that time.
  - **Starting sky**: the weather the level opens with, before the normal spells take over.
  - **Unit cap for the player** (at or below the game's own limit).
  - **Daylight range**: minimum and maximum for the day and night light level, as a two-ended slider beside the wind and sunlight ones, so a story level can be held in dusk or never reach full dark. This is the light itself (what the player sees, and night sight), separate from the existing `solarMin` / `solarMax`, which only limit what solar panels receive.
  - The client works out sun, wind and weather for itself from the seed and the tick, so every one of these must reach it with the match's set-up data (as `climate` does in `welcome`) and be applied identically on both sides; none may draw from the simulation's `Rng`.
  - A **Dev Options** control for each where one does not exist (AGENTS rule 9); the weather tab already forces sun, wind and sky.
- [ ] Per-faction tunables are already in the factions panel (M3): starting matter, team, bot skill and pace. Triggers can change the weather during play (`weather(sky, intensity)`, built in M5b).

**Done when:** a level saved with one allowed sky and fog off plays that way from the Campaigns menu; a level set to start at night with the cycle stopped stays dark on client and server alike; the daylight, wind and sunlight ranges hold in a headless test over a full day; the unit cap refuses the next unit; each victory preset can be chosen and wins the level as described; tests cover the pure edits and the round trip.

### M3f: Right-click menus and property dialogs

Asked for by the user 2026-11-24. The M3 inspector edits the selection in a side panel; this adds a context menu on every kind of entity on the map and a dialog (modal) that edits **every** property the level format stores for it, so a scenario can be tuned without hunting through panels. Built 2026-11-24 (never seen in a browser). Pure logic in new modules with tests; dialogs follow `STYLE.md` (focus trap, Esc cancels, Enter applies, Reduce motion); each Apply is one undo step.

- [x] **Context menu framework** (`leveleditor/contextMenu.ts`): right-click on the map opens a menu for what is under the pointer (or the whole selection when the pointer is on a selected item; a mixed selection offers only the common actions). Right-click on empty ground gives Paste, Place here (submenu of the palette sections), New region/marker/path here. Right-click no longer drops the tool when it lands on an entity (Esc still does). Keyboard: the Menu key and Shift+F10 open it for the selection. Pure `menuFor(doc, hit, selection)` returns the items, so it is testable without a DOM.
- [x] **Common actions on every entity**: Properties… (opens its dialog), Rename, Duplicate, Copy, Delete (confirm when a trigger names it), Select all of this kind / owner, and Copy constant name (`U_…`, `R_…`) for use in triggers.
- [x] **Units and buildings dialog** (done in code; the format has no facing, so there is none; the program belongs to the class, so the dialog shows its lock and opens the Designer on it instead of editing source inline) (all `LevelPlaced` fields): **Faction** (dropdown of the level's factions with colour chips; changing it is refused with a reason when the class is not known to that faction, or offers to switch to the same-named class), class (filtered to the faction), tile x/y, facing if the format has it, hp %, energy %, finished or construction site with progress, cargo (matter and kind), name (unique), and the program source for a level class when the class lock allows. Also a "Make a trigger for this" shortcut that adds a `Destroyed` trigger naming the object.
- [x] **Resource fields dialog** (the format stores no field kind and no feature variants: tile and amount, kind of feature and tile): tile, amount, kind if any. **Features dialog**: kind, tile, variant fields. Both with a live footprint check.
- [x] **Regions dialog** (done in code; the format stores no region colour, label switch, marker facing or closed paths, so none are offered): name, x, y, w, h, colour or label visibility; "Watched by triggers" list (read-only, from the script). **Markers**: name, x, y, optional facing. **Paths**: name, point list (add, remove, reorder, edit each point, close or open), with the path drawn live on the map while the dialog is open.
- [x] **Faction dialog from the map**: right-click a faction's start marker or the owner chip to open the full faction dialog (name, colour, kind, team, starting matter, start type and tile, bot skill, pace and home). The existing factions panel opens the same dialog.
- [x] **Multi-selection dialog**: edit the properties the selected items share (faction, hp %, energy %, site) and leave the rest unchanged ("mixed" shown as a placeholder); Apply changes only the fields touched.
- [x] **Validation**: every dialog runs the same checks as the placement tools (`Occupancy`, unique names, class known to faction, caps) and shows the reason beside the field; Apply is disabled while invalid. The Problems list updates on Apply.
- [x] **Trigger-aware renames**: a rename in any dialog goes through `renameInScript` (`leveleditor/renames.ts`), as the inspector already does for most kinds; add class rename here, which was missing.
- [x] **Dev and docs**: `STYLE.md` "Level editor" gains the context menu and dialog conventions; `TODO.md` gets the browser checks.

**Done when:** every entity kind on the map opens its menu on right-click and its dialog from Properties…; changing a unit's faction from the dialog changes its owner (and its colour on the map) in one undo step, and is refused with a reason when invalid; each dialog field round-trips through `serialiseLevel` and `parseLevel`; multi-selection edits touch only the fields changed; tests cover `menuFor` for every entity kind and the pure apply functions.

### M3b: Embedded designs and part limits

- [x] **Level classes** (`classes`): the Level rules tab lists them; New and Edit open the existing Designer on a level class, saved into the document. Each says which factions own it, whether the player may produce it, and whether it is `required` (always available to the player in this level; see M3c). Once defined, it appears in the palette. *Format, build and server (defined with their rules, placed by `build.ts`, produced only where `playerMay`) done 2026-11-24; the editor tab is the editor agent's.*
- [x] **Lock states** (server enforcement and Designer controls done 2026-11-24; the lock selector in the editor is done too) (decision 19): each level class given to the player has a `lock`, set in the editor, with four values. It is the one rule for what the player may change; it replaces the earlier idea of deriving this from the part limits.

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
- [x] **Origin flag**: `Blueprint` and `BlueprintInfo` gain an `origin` (`level` or absent). Three places must honour it (Challenge 15):
  - `snapshotDesigns` (`client/src/designs.ts`) leaves level classes out, so they never reach the player's saved designs or a download by themselves (M3c lets the player save one they were given, by choice).
  - `loadDesignsInto` never matches a saved class onto a level class and never retires one.
  - The Designer's class list marks them as belonging to the mission, with a badge for each lock (design, script, or both).
- [x] **Part limits** (`limits`; enforcement, Designer and the editor's checkboxes done 2026-11-24): checkboxes for chassis and modules in the Level rules tab, grouped as the Designer groups them, plus the starter classes the player begins with. Count caps per part kind and campaign-wide defaults in `campaign.json` **(later)**.
  - Enforced in `BlueprintRegistry.define` with a per-owner allowed set, so every route (designer, saved session, upload) is covered by one check.
  - The in-match Designer offers only allowed parts.
  - A saved class that uses a forbidden part is listed as "not available in this mission", not as a load error.
- [x] **Protect the player's saved designs**: in a level with limits, the match holds fewer classes than the player's saved set, and today's autosave would overwrite the saved set with that smaller one. Until M3c gives campaigns their own store, the autosave is simply **switched off in campaign matches**. M3c replaces that with saving to the campaign's store.

**Done when:** tests show that a level class is absent from the design file a client would save; that a saved class with the same name does not replace it; that each of the four lock states allows and refuses the right changes on the server, whatever the client sends; that a forbidden design cannot be defined, produced or placed; and that playing a limited level leaves the player's saved designs intact.

### M3c: Design stores: campaign designs and the multiplayer deck

Today there is one saved set (`wst-designs` in `localStorage`): every match restores all of it on joining and autosaves over all of it, and the main-menu Designer (`localdesigns.ts`) edits the same set. This milestone splits that into three, which also removes the data-loss risk in Challenge 15 at the root.

- [ ] **Library**: every design the player has. The existing saved set becomes the library; nothing is lost and nothing needs the player's attention.
- [ ] **Deck**: the part of the library taken into multiplayer and single-player skirmish matches. Each library design is in or out of the deck.
  - The main-menu Designer shows the two side by side and moves designs between them by drag, a button and multi-select. A design out of the deck is kept, not retired or deleted.
  - Joining a match sends only the deck. `loadDesignsInto` retires own classes the set does not mention but spares unmentioned defaults, so a starter class taken out of the deck has to be sent as left out on purpose.
  - A design made or changed during a match is saved into the library and joins the deck. The in-match autosave **merges by name** and never drops library designs the match did not load (the match now always holds less than the library).
  - Migration: every design in today's saved set starts in the deck, so matches behave exactly as before until the player changes something. The design file gains a version and the deck flag; download and upload carry it.
- [ ] **Campaign designs**: one store per campaign (`wst-campaign-designs-<campaign id>`), loaded in every level of that campaign and filtered by each level's limits.
  - The store is the player's **campaign deck**. A level plays with: the starter classes the level allows (the **campaign defaults**), the level's own classes given to the player, and the campaign deck.
  - **The player chooses how to start** (decision 15): the briefing screen offers **Use the campaign's designs** (defaults only) or **Bring designs from my library**, which opens a picker of the library with each design marked as allowed by this mission's limits or not. The choice can be changed later from the Designer, in a mission or between missions. Bringing a design in copies it; the library keeps its own.
  - **Required classes** (decision 15): a level class can be marked `required` in the editor, for units the story needs. It is always available in that level whatever the player chose, and cannot be removed from the deck, retired or replaced by a design of the same name. Whether it can be changed is set by its `lock` (M3b).
  - In a campaign match the Designer's save has two targets: **Save for this campaign** (the default, and what the autosave does) and **Save to my library** (a copy; it joins the multiplayer deck only if the player adds it). Nothing is written to the library unless the player asks.
  - **Parking** (decision 16): a campaign design that a level's limits forbid is shown as "not available in this mission" with a **Move to my library** button, which takes it out of the campaign deck and keeps it in the library. It can be brought back in a later level that allows it.
  - **Level classes given to the player may be saved to the library** (decision 17), by the same two buttons, whatever their lock: a lock applies inside the campaign, and the library copy is an ordinary design the player may change. (A locked script is readable anyway, so the copy reveals nothing new.) **Classes of enemy, neutral and scripted factions are never exposed**: not listed in the Designer, their programs never sent, no way to copy them. The origin flag (M3b) still stops any level class reaching the library without the player asking.
  - A level class the player has reprogrammed (where its lock allows) is kept in the campaign store as their version of that class, and applied again in any level of the campaign that has a class of the same name and parts. Retry and later levels keep the player's work.
  - Campaign progress has a reset; offer "also clear my designs for this campaign" beside it.
- [ ] `DesignStore` (`client/src/designs.ts`) takes the store it reads and writes as a parameter (library with deck, or one campaign), in place of the fixed key.
- [ ] `STYLE.md`: the deck and the two save targets; the Manual gets a short section. The deck is seen by every player, so it gets a changelog entry when it ships; the campaign half stays unannounced while campaigns are dev-only.

**Done when:** tests show that an existing saved set migrates with every design in the deck and loads into a match as before; that a design out of the deck is not sent and is still in the library after a match; that a campaign match changes only the campaign store unless the player saves to the library; that a reprogrammed level class survives a retry and the next level; that a required class is present whichever start the player chose and cannot be removed; that an enemy or neutral class's program is never sent to the player and cannot be saved; and the deck, the start choice, both save targets and parking are checked in a browser.

### M3d: Pause while designing (single player)

- [x] In a single-player room (`Match.single`: skirmish and campaign) the game pauses while the Designer is open. Client message `designing` (on or off), sent from `Designer.toggle`; the server ignores it in any room with more than one human seat.
- [x] It is a quiet pause kind: the client shows a small "Game paused while you design" label inside the Designer, not the pause notice. Game time, bots and the mission director all stop.
- [x] Commands still apply while paused, so uploading a program or saving a design works at once; units reboot into it when time resumes.
- [x] The flag is cleared when the socket closes, and the client sends it again after a reconnect if the Designer is still open, so a dropped connection cannot leave the match stuck.
- [x] The Designer cannot be opened during a cutscene (input is locked), so the two pauses never overlap. **Done 2026-11-24 (M7b)**: `DesignerActions.blocked` returns `state.sceneOn`, the Designer closes if a scene starts, and the server ignores `designing: true` while a scene runs.
- [x] Players will notice this in Single Player, so it gets a changelog entry.

**Done when:** a server test shows the simulation tick does not advance between `designing` on and off in a solo room, and does advance in a two-player room; a dropped socket clears it; checked in a browser.

### M4: Play-test loop

- [x] **Test** button (done 2026-11-24): post the in-memory document to a dev endpoint, which keeps it under a temporary id (memory only, a handful at most, expiring) and opens `?mode=campaign&test=<id>` in a new tab. The Dev Options work there as usual.
- [x] Test options (fog off done 2026-11-24): fog off; start from a chosen marker **(later)**; fast-forward to a time **(later)**.
- [x] Mission log in the dev panel (with M5b; **done in code 2026-11-26**, not seen in a browser): triggers fired, calls run, script faults, objective changes.

**Done when:** an unsaved edit is playable within a few seconds of pressing Test, and the editor tab still holds the document afterwards.

### M5a: Flow language per host (refactor, no behaviour change)

- [x] `FlowHost` gains `events` (the event table and its lookups) and `blocks`. `check.ts`, `compile.ts`, `config.ts`, `text.ts` and `blocks.ts` read them from the host; `isCustomEventName` takes the host's table.
- [x] The unit host carries today's `EVENTS` and `BLOCKS` unchanged. Event ids, compiled code and saved designs must not change. (Golden fingerprints of 53 built-in programs in `engine/test/flow-host-golden.test.ts` pass; toy host in `engine/test/flow-host.test.ts`.)
- [x] Client: `editor.ts` (autocomplete, hover, lint), `FlowDocument`, `GraphView` and the docs generators take a host parameter in place of importing `FLOW_HOST`, `UNIT_API`, `EVENTS` or `BLOCKS`. **Done 2026-11-24** (`FlowDocument.host` is public and the text view reads it; `createTextView` takes `ctx.constantDocs`; `graphOps` calls and `paletteItems` (now `flow/palette.ts`) take a trailing `host = FLOW_HOST`; `hostDocs.ts` generates the events, blocks, calls and constants tables per host; tests in `client/test/hostEditors.test.ts`).
- [x] A flag on `BuiltinSig` for blocking calls and its compile path (from Spike A). The unit host has no blocking calls.

**Done when:** a test compiles every starter class before and after and the outputs are identical; a toy host with one event and one call compiles and runs in a test; no unit name is reachable through the toy host; the perf tests are unchanged.

### M5b: Mission runtime

- [x] **Triggers.** The mission script is one flow document; each handler is a trigger with a name, an event block and a body. Per trigger: `enabled` at start and `once` or `repeat`, kept as a mask in the director and applied with the existing `accept` filter on `raise`. Mission state is ordinary program variables (`let`). **Done 2026-11-16**: stored in `LevelDoc.triggers` as `{ script, triggers: [{name, enabled, once}], objectives }` (docs/level-format.md); the Nth handler is the Nth trigger.
- [x] `engine/src/mission/host.ts`: `MISSION_HOST` with its own events, calls and blocks. Per level it adds a constant for every named thing, checked at compile time: regions `R_…`, markers `MK_…`, paths `P_…`, named objects `U_…`, factions `F_…`, triggers `T_…`, classes `C_…`, strings `S_…`, objectives `O_…`. **Done 2026-11-16**: constants `R_ MK_ P_ U_ F_ T_ C_ S_ O_` + capitals with non-alphanumeric runs as `_`; clashes rejected.
- [x] `MissionDirector` (`engine/src/mission/director.ts`): one `FlowState` with its own cycle budget, a queue large enough for the level, and no memory or CPU parts. `Match` calls `director.step()` after `sim.step()` and before `commit()`, so it can read the tick's `sim.events`. A dropped event or continuation is a fault reported in the mission log, never silent. **Done 2026-11-16** (`MissionDirector`; the server steps it and sends `missionState`; scene clock is a plain step counter; no scene pause yet).
- [x] Events, first slice: `Start`, `Every`, `Timer`, `Entered` / `Left` (region, faction, unit kind), `Destroyed` (named object, class or faction), `Built`, `Held` (matter or unit count passes a threshold). **(later)**: `Produced`, `Damaged`, `ObjectiveDone`, `PlayerChoice`. **Done 2026-11-16** (`Start Every Timer Entered Left Destroyed Built Held`; `Built` and `Destroyed` read `Simulation.finishedSites` and `.deaths`).
  - `Destroyed` reads `SimEvent.Death`; `Built` needs a small hook where a site finishes.
  - Region events track membership only for regions a trigger watches, through the spatial grid, every few ticks (Challenge 7).
- [x] Calls, first slice: **Done 2026-11-16** (all listed calls; the "(later)" ones are not built).
  - World: `spawn(class, faction, marker, count)`, `remove(name)`, `give(faction, matter)`, `field(marker, amount)`, `weather(sky, intensity)`, built on the `game/dev.ts` helpers.
  - Units, the player's included: `order(name, MOVE | ATTACK | …, marker)`, issued through the same path as a player's order for that owner, so existing unit programs obey it with no change to the unit language; `setOwner`, `setHp`, `setEnergy`, `hold(name, on)` (the unit's own program is suspended while held).
  - **Immunity** (decision 10): `immune(faction | ALL, on)`, a global toggle usable in or out of a scene. While on, nothing that faction owns loses hit points or modules; the check sits in `Simulation.damage`, the one place hits land. The spec must say what it does not cover (a unit over a void, decay from no energy). It is never switched on automatically: a `RUNNING` scene that needs it calls it, and `endCutscene()` does not clear it. `immuneNow(faction)` reads it.
  - Queries: `count(faction, class, region)`, `alive(name)`, `inRegion(name, region)`, `pool(faction)`, `time()`.
  - Mission flow: `objective(O_…, SHOWN | DONE | FAILED | HIDDEN)`, `win()`, `lose()`, `enable(T_…)`, `disable(T_…)`, `after(ticks, id)`.
  - **(later)**: `drop`, `terrain`, `explode`, `fire`, `stun`, `breakModule`, `repair`, `setModule`, `patrol`, `aiAttack`, `aiPace`, `aiOn` / `aiOff`.
- [x] **Blocking calls** (from Spike A): `wait(ticks)` and the cue calls (`say`, `camera`, `fade`) suspend the trigger and resume it at the next statement, so a scene reads top to bottom. Other triggers keep running meanwhile. **Done 2026-11-24 (M7b)**: `wait`, `say(S_KEY)`, `camera(marker, ticks?, zoom?)`, `follow(object, ticks?, zoom?)`, `fade(level, ticks?)` block; `ping`, `highlight`, `arrow` do not. Each resumes through `resumeBlocked`; a cue that is skipped or dropped returns at once.
- [x] **Cutscenes** (**done 2026-11-24, M7b**): `cutscene()` pauses the world; `cutscene(RUNNING)` does not; `endCutscene()` ends either. A scene also ends when its trigger finishes (or faults), and is skipped after 3000 scene ticks.
  - The director counts its own **scene clock**, one per server tick whether or not the world steps. Blocking calls wait on that clock; `Every`, `Timer` and `time()` use world ticks.
  - While a scene pauses the world, `Match` skips the bots and `sim.step()` but still steps the director. World calls made in the scene still apply and are sent (commands already work while paused).
  - It is a new pause kind, so the client shows the scene, not the pause notice. A dev pause or a real pause stops the director too.
  - **Skip**: the director marks the scene as skipping; every blocking call returns at once and cues are not sent, but world calls still run, so the world ends up as if the scene had been watched.
- [x] Victory and defeat: the presets are built-in triggers; `script` leaves it to `win()` and `lose()`. `Match.checkVictory` asks the director first. **Done 2026-11-16** (`missionResult`, `endsByScript` in `server/src/levelMatch.ts`; the presets are not built-in triggers: `script` simply defers to `win()`/`lose()`).
- [x] Dev tools (AGENTS rule 9): a Mission tab in Dev Options to fire a trigger by name, set an objective, switch immunity for a faction or everyone, and skip or end a scene; covered in `server/test/dev.test.ts`. **Done 2026-11-24**: DevCommands `missionFire`, `missionObjective`, `missionImmune`, `missionScene` (`skip` or `end`) and their server tests; the Mission tab has trigger, objective, immunity and Cutscene Skip/End controls (not seen in a browser).

**Done when:** `engine/test/mission.test.ts` covers each event and call headless; a scripted level run twice gives identical state, with and without a pausing scene; an endless loop faults the trigger and the match goes on; a mission case is in `perf.test.ts`; First Steps' three objectives complete and the level is won by triggers alone.

### M6: Triggers inside the editor

- [x] **Triggers** tab: a list on the left (name, event, enabled at start, once or repeat; add, duplicate, reorder, delete) and the selected trigger's body on the right. Text view first; the graph view second, which costs little once M5a is done because both views take a host. **Done in code 2026-11-24** (not seen in a browser): the page is `triggersPanel.ts` over the pure edits in `triggers.ts`. The editor shows the script's shared header (its `let` lines and opening comments) followed by the one trigger's block, in a Text or Graph view of one `FlowDocument` on the level's mission host; its text is split back with `splitScript` / `setTriggerText` after a 500 ms pause (and on tab change, undo and focus loss), as one undo step. A text with no block or two blocks is refused with a message (use Add trigger); a text with a syntax error stays in the editor and is not written until it parses. Every operation keeps the Nth block as the Nth trigger (tested), and a hand-edited level whose lists differ in length is padded and reported. The views are rebuilt only when the level's constants change (a host's constants are fixed at creation). The tab also holds the Objectives list editor (key, text, starting state, move, duplicate, delete) and a folded Mission API reference.
- [x] Each editor instance is created with one host and shares nothing with the other, so the unit Designer and the trigger editor cannot offer each other's names. **Done 2026-11-24** (M5a client half; the Triggers tab builds its own `FlowDocument`, text view and graph on `missionHostFor(levelNames(...))`).
- [x] Pick from the map: clicking a region, marker or object while editing inserts its constant; selecting a trigger highlights what it refers to. **Done in code 2026-11-24** (not seen in a browser): on the Triggers tab the page takes only the left part (`.le-page.split`), so the map stays in view; a click on a region, marker, path or named unit puts its constant at the text view's cursor (`itemConstant`), and the overlay outlines in yellow whatever the shown trigger's text refers to (`referencedItems`). Pan and zoom still work; other map tools are off on this tab.
- [x] **Strings** tab: dialogue lines with a speaker, keyed; warnings for unused and missing keys. **Done in code 2026-11-24** (`strings.ts`, `stringsPanel.ts`; not seen in a browser). Portraits **(later)**.
- [x] Renaming a region, marker, object or string updates every trigger that uses it. **Done 2026-11-24 for regions, markers, paths, named units, string keys, factions (`editFaction`), triggers and objectives (`renameTrigger`, `renameObjective`)** (`renames.ts`). Classes have no rename in the editor (the Designer makes and removes them), so nothing hooks `renameInScript` for them.
- [x] One problems list for compiler errors and level problems. **Done in code 2026-11-24**: `missionProblems` (compiled once per script and set of names, cached) adds the mission host's errors with their trigger and line, constants that clash, a script and trigger list of different lengths, objectives the script never mentions, and `immune(..., ON)` with no OFF to the same list. A cue that could reveal fogged ground is not checked (not cheap).
- [x] Mission API reference pages generated from the host's metadata, separate from the unit pages. **Done in code 2026-11-24**: a folded "Mission API reference" inside the Triggers tab (`missionApiHtml`: events, calls by group, constants, from `MISSION_HOST` through `hostDocs.ts`); the player Manual is untouched.

**Done when:** First Steps' triggers are written entirely in the editor; a test asserts that the autocomplete, graph palette and docs built for each host list only that host's names.

### M7: Narrative presentation

- [x] Protocol: `cue` (one per cue, with an id and a length in ticks) and `missionState` (objectives, overlays, scene on or off, pausing or not), resent whole on join so a refresh in mid-scene recovers. Client message `skipScene`, and `choice` **(later)**; both are ordinary commands applied at a tick. **Done 2026-11-24 (M7b)**: `cue { id, ticks, body }`, `missionState.scene { on, pausing, cues }`, `skipScene`.
- [x] Objectives panel with states, and a short tick when one completes. **Done in code 2026-11-16 (M7a; not seen in a browser)**: `objectives.ts` (logic), `objectivesPanel.ts` (DOM), rebuilt only on `missionState`.
- [x] Dialogue box (**done 2026-11-24, M7b; not seen in a browser**): speaker, typed-out text (instant with Reduce motion), click to advance. Advancing only shortens what is shown: line lengths are fixed in ticks on the server (Challenge 8).
- [x] Camera cues (**done 2026-11-24, M7b; not seen in a browser**): pan and zoom to a marker, follow a unit, using the renderer's camera easing; cuts in place of moves with Reduce motion. Player panning is off while a scene holds the camera. Camera along a path **(later)**.
- [x] Scene mode (**done 2026-11-24, M7b; not seen in a browser**): letterbox bars, UI hidden, input locked, **Skip** on Esc.
- [x] Map overlays (**done 2026-11-24, M7b; not seen in a browser**): ping a marker, highlight a region, an arrow on a unit; drawn in the renderer's overlay layer with reused objects, never rebuilt per frame.
- [x] Fade to and from black (**done 2026-11-24, M7b**); title cards **(later)**.
- [ ] Visual-only effect cues reusing the client's blasts, sparks and smoke **(later)**; sound and music cues through `gameSounds.ts` and `music.ts`, with new ids in `SOUND_EVENTS.md` **(later)**.
- [ ] Editor preview of one trigger's cues on the static map **(later)**.

**Done when:** First Steps opens with a pausing scene (camera move, two lines of dialogue), which can be watched or skipped with the same result; objectives tick off; reloading the page in mid-scene recovers; all of it respects Reduce motion.

### M8: Campaign authoring and removing Tiled

- [x] Campaign pane (**done in code 2026-11-26**, not seen in a browser): create a campaign, order its levels, edit `campaign.json`, briefing editor with preview.
- [ ] Rebuild the storyline levels in the editor and record every gap found. **Gaps recorded 2026-11-26** by a headless audit (`server/test/levels-audit.test.ts`; list in PROGRESS.md); the rebuild itself is for a person in the editor.
- [x] **Delete `editor/`** (**done 2026-11-26**; `TODO.md` still names it in the Campaign flow item) and its scripts (decision 5), and update `campaigns/README.md`, `docs/game.md`, `docs/server.md`, `STYLE.md`, `TODO.md` (the Tiled check under "Campaign flow") and `PLAN.md`. No importer.
- [x] End-of-campaign screen, campaign music and briefing images (**done in code 2026-11-26**, not seen in a browser) (`PLAN.md` Campaigns item 5).

### Later (out of scope)

- **Releasing the editor to players**: the file store is already the save path. What remains is dropping the dev gate for the editor (not for the dev store), an upload route for playing a downloaded level under stricter limits, and sharing.
- Co-op campaigns (more than one `player` faction), checkpoints and saving in mid-mission.
- Localisation of `strings`.
- **Player choices in dialogue, with a graphical conversation editor** (parked 2026-11-26, user's decision): a blocking `choose(S_PROMPT, S_A, S_B, ...)` call (or a `PlayerChoice` event) that shows buttons in the dialogue box and branches the script on the answer. It needs the call and its cue, the choice UI in the dialogue box (a scene: input locked, paused), a validated client-to-server answer (one answer, only while a choice is open), a deterministic answer when the scene is skipped (the first option), a rule for who answers in co-op, and one headless test per branch. The user prefers to build this together with a **graphical rewrite of the conversation editor** (a node/flow view of the dialogue: lines, speakers, choices and where each branch goes), so the shape of a conversation is easy to see and write; the Strings tab and `say(S_KEY)` stay as the plain form. Not started; design it as one piece of work, not as an engine call first.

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
