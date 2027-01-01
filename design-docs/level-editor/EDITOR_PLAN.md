# Level editor plan

A built-in level editor for campaign missions: terrain, placed objects, regions, mission scripts (triggers), objectives and narrative presentation (dialogue, camera moves, overlays, effects).

**Built 2026-11-16 and 2026-11-17**, dev builds only (`__WST_DEV_TOOLS__`). Most of it has never been used in a browser by a person: the checks are in `TODO.md`. File format: [level-format.md](level-format.md). The build plan, milestone by milestone, was removed on 2027-01-01 and is in git (`git show f36bcab:design-docs/level-editor/EDITOR_PLAN.md`).

**What it is for** (John, 2027-01-01): trying out layouts and play-testing. The source of every campaign level is its build script, which overwrites changes made here; see [campaigns.md](../narrative/single-player/campaigns.md). Rebuilding the storyline in the editor is dropped.

## 0. Open work

- The browser checks in `TODO.md`.
- The known gaps in section 7.
- Same rail treatment for the right pane, if it feels cramped.
- Later: polygon regions; stamp, raise and lower tools and layer toggles; preview of one trigger's cues, and of points of interest, on the editor's map; camera along a path; title cards; portraits in the cutscene `say` box.
- Later: releasing the editor to players (drop the dev gate for the editor but not for the dev store, an upload route with stricter limits, sharing), co-op campaigns, checkpoints and saving in mid-mission, localisation of `strings`.

Code comments name the old milestones: M3b is level classes, locks and part limits; M3c the library, deck and campaign designs; M3e the level settings.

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

## 4. Level designs, limits and the deck

Both parts are built; this is the design they follow. The other milestones are in git (see the top).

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
- [x] (**done in code, not seen in a browser**) `STYLE.md`: the deck and the two save targets; the Manual gets a short section. The deck is seen by every player, so it gets a changelog entry when it ships.

**Done when:** tests show that an existing saved set migrates with every design in the deck and loads into a match as before; that a design out of the deck is not sent and is still in the library after a match; that a campaign match changes only the campaign store unless the player saves to the library; that a reprogrammed level class survives a retry and the next level; that a required class is present whichever start the player chose and cannot be removed; that an enemy or neutral class's program is never sent to the player and cannot be saved; and the deck, the start choice, both save targets and parking are checked in a browser.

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

20. **Build scripts are the source of campaign levels** (2027-01-01); the editor is for layout and play-testing.

No questions are open.

---

## 7. Known gaps

Found on 2026-11-17 by building levels with scripts: First Steps and the rest of the old tutorial (3 to 19), then the storyline (20 to 29). Fixed ones were removed on 2027-01-01 and the numbers kept. Where a gap says "wanted", check [level-format.md](level-format.md) first: several calls were added later the same day (objective state, named spawn groups, harvested since start, the survive clock), and the storyline levels may not use them yet.

3. **PARTLY FIXED 2026-11-17 (a level class's `program` may now be text as well as stored JSON; `order()` on a unit with no program writes a mission-log line; the editor still needs a starter-program picker):** **A class with no program ignores `order()`**, and `order()` still returns 1 (accepted). The Training Drone needs the starter fighter program, and a level class's `program` is the stored JSON form, not text (text gives "The program is not valid JSON" and the class is built with none). The build script imports `FIGHTER_PROGRAM`; the editor must offer starter programs and a text-to-stored conversion for level classes.
7. **Part limits cannot say "only".** The limit lists must also carry the parts every unit needs (CPU, motor, sensor), so "light chassis, light gun, cargo bay and build arm only" is `chassis.light` plus those six module ids. Stage 5's "saved for the Tutorial campaign and there again in level 2" (M3c) was not exercised here.
8. **Authoring friction.** The level is generated by `scripts/build-first-steps.mjs` (no browser): constants (`F_TRAINING_DRONES`, `C_RESOURCE_SILO`) must be known before writing the script; the trigger list must be kept in step with the order of `on(...)` by hand; the Held threshold, region and marker coordinates came from reading the file, not from the map. Editing the written file in the editor later will keep the script as text only.
9. **Not covered by the host.** No call to move the camera outside a scene, no objective on screen for a count of kills, no way to name a faction's whole camp as one `Destroyed` target besides `count(F_X, ANY, ANY)` in the handler.

10. **STILL OPEN (needs the campaign loader, menu and progress changes; `objectiveState` removes the shadow variable, not the `next()` pair):** **A bonus level is a campaign-order problem.** The only way to make a level optional is to list it in `maps` and have the earlier level skip it with `next(L_X)`, so Making a Stand must call `next(L_03_THE_GAUNTLET)` in `Start` and switch to `next(L_02A_RELAY_RUN)` on the optional objective; a level that forgot the first call would walk into the bonus. Wanted: an `optional` flag on a level in `campaign.json` (skipped by the default order, reachable only by `next`), and a campaign pane note for it.
13. **PARTLY FIXED 2026-11-17 (`U_HQ` and `U_BUILDER` name them for scripts: `Destroyed { unit: U_HQ }`, `alive`, `arrow`; the `destroy-named` preset still names placed objects only):** **No name for the player's own HQ, so no `destroy-named` for it.** "Keep your headquarters standing" is a `Destroyed { class: C_HQ, faction: F_YOU }` trigger plus `lose()`, not a defeat preset; the preset only fits a placed player building (the Gauntlet's Ridge Beacon, a Power Pylon placed for the player). With a `destroy-named` defeat the elimination loss no longer applies, which is fine here only because the beacon is the player's last thing to lose.
15. **Part limits and level classes.** Making a Stand's limits had to list the whole kit by hand again (eleven module ids) to add armour and the cannon; "the starter kit plus armour plate" is not expressible. The ready-made Bulwark armoured fighter needs a Vehicle Factory (medium hulls); nothing in the level says so or checks the player can get one, and building it was not exercised in a headless run.
19. **STILL OPEN (as are 7, 8, 9, 10 and 15: part-limit presets, the optional-level flag, a camera call outside scenes and an editor warning on script-rebuilt levels all need editor or campaign-menu work):** **Faction names are constants.** Renaming the opposition to "Training Drones" changed `F_...` and the player's saved progress is by level id so it was safe, but the editor's rename-updates-triggers did not apply because the level was rebuilt by script; nothing warned.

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