# Water, lava and void

_Moved from `PLAN.md` on 2027-01-01._

## Water, lava and void (planned and built 2026-10-30)

**As built (2026-10-30), where it differs from the plan below:**

- All five phases landed in one go, so there was no interim "liquids blocked for everyone": shallow water is wadable by every ground drive from the start (`DEFAULT_WADE` 2), amphibious reaches 5, hover 8.
- Path cost was measured first (`PROGRESS.md`): a corner-to-corner search on the river map costs 2716 cells against 2527 for a dry map of the same size, so no extra mitigation was needed. `perf.test.ts` has a budget for it.
- Generator: `LiquidSpec` has `lakes`, `lava`, `chasms`, `rivers`, `bridges` and `free`. `free` scatters bodies over the whole map instead of mirroring them (the user asked for asymmetric maps; what matters is that bases are joined). Rivers are never mirrored and are crossed by dry bridge strips, not shallow fords. Connectivity is checked from the first base, not the map centre (the centre can be a river), and only carves a dry corridor where a base is cut off. Four maps: Lakeland, Twin Rivers, Cinder Fields (free-form) and The Rift (mirrored chasms and lava). 2026-11-16: Lakeland, Cinder Fields and The Rift were replaced by seven maps that use mirrored (not `free`) liquids so every corner is equal; Twin Rivers stays.
- Scripts: `depthAt`, `wade`, `escapeX`/`escapeY` calls, a `LeaveLava` block, and starter classes Skimmer (hover), Amphibian and Wader (amphibious). Bots and the horde add a hover Skimmer on a map with liquid; dry maps are unchanged (checked against the old generator on 88 map and seed pairs).
- Dev tools: a `terrain` command (paint radius 0 to 20 at the target) and a `terrainPatch` server message (cells as index and signed elevation, at most 4096 a message), on a new Terrain tab.
- Not built: rain ripples on water, flames not burning on water, hover spray, a minimap mark. Old routes of units already walking do not re-plan after a dev paint until they get stuck.

**Open follow-ups:** bridges are only dry strips (no bridge art, and nothing a player can build or destroy: a buildable or breakable bridge would be a gameplay feature of its own); hover and amphibious unit art is a plain larger hull (`art.ts`), and the numbers (costs, speeds `WADE_SPEED_PERMILLE`, lava damage, the 5 per tier heat) are first guesses to tune by playing; bots field Skimmers but do not use Waders or Amphibians for harvesting or assault; the player-like AI (`ai.ts`) does not know liquids; a sound for wading or lava; `Terrain.roomFor` is keyed by climb and wade, so a hover or amphibious big hull adds one more full-map pass whenever buildings change (no such unit exists yet; watch it if one does).

Why: the map is rock or open ground. Liquids add terrain that slows or blocks ground units without blocking sight or shells, and gives hover and amphibious motors a reason to exist. Performance analysis (2026-10-30): per-tick and per-frame cost is negligible (one byte read per moving ground unit, as the legs slowdown already does in `movementSystem`; the bed is drawn once per map). The real costs are (a) pathfinding once some cells are slow rather than blocked, and (b) the many places that read `passable === 1` as "open ground at height 0" (82 uses in 23 files).

**Decisions (agreed 2026-10-30):**

- **Elevation is one signed scale per cell**: 1..9 rock (unchanged), 0 dry ground, below 0 liquid, with the kind fixed by depth band:
  - -1, -2 **shallow water**: ground units may enter, slowed (W4; blocked until then). Hover at full speed.
  - -3 to -5 **deep water**: blocked for ground units unless amphibious or hover.
  - -6 to -8 **lava**: blocked for every ground unit; hover may cross but burns (W5).
  - -9 **void**: flying units only.
  - Tradeoff accepted: no shallow lava or shallow void. If that is ever wanted, add a separate liquid-kind byte layer (about 25 KB on the largest map; no speed cost) instead of stretching the scale.
- **In memory**: a new `Terrain.depth: Uint8Array` (0 dry, 1..9 = the bands above) beside `heights`, rather than turning `heights` into an `Int8Array`, so rock code is untouched. `elevationAt(x, y)` returns the signed value.
- **`passable` keeps meaning "dry open ground"** (1 only at height 0, depth 0). So every existing check that does not know about liquids is conservative: it treats liquid like rock, i.e. blocked. Only the places that must tell rock from liquid change (the W1 audit below).
- **Wire form**: still one character per cell, sent once. '0'-'9' as today; depth 1..9 as 'a'-'i'. `Terrain.decode` clamps unknown characters to '0' as it does now. Server and client ship together, so no version flag is needed.
- **Player programs**: `heightAt(x, y)` keeps its 0..10 contract (liquid reads 0) so existing programs keep working. New `depthAt(x, y)` returns 0..9 (0 dry). Document in `api.ts` and the manual that "height 0" no longer means "you can stand there". Mention it carefully in the changelog when W2 ships.
- **Gameplay is per cell; drawing is smoothed.** A drawn shoreline may cut a corner by at most about 0.35 tile, but every liquid cell's centre is drawn as liquid and every dry cell's centre as dry (tested).

**W1. Encoding, drawing, liquids blocked** (no new parts; nothing slower yet)

1. `Terrain.depth`, `elevationAt`, `encode`/`decode`, a `MAX_LIQUID_DEPTH` and band constants in `rules.ts`.
2. **The `passable` audit**:
   - `heightAt` must return 0 (not `max(1, heights)`) on a liquid cell.
   - `enterable` (legs) must refuse liquid.
   - Vision opacity (`vision.ts`, `!passable || occupied`) becomes rock-or-building, so lakes do not block sight.
   - The renderer's rock fill (`fillShape((x, y) => !open(x, y))`) and wall outline must use "rock", not "not passable".
   - `features.ts`, `simulation.ts` spawning/landing and `footprintFree` stay correct by the conservative rule, but get a test each.
   - Shells (`shell.ts`) need no change: liquid is below every shell.
3. **Dev tools**: a `terrain` `DevCommand` that paints an elevation (dry, a rock height, a water depth, lava, void) over a radius at the target, on a new **Terrain** tab in Dev Options, covered in `server/test/dev.test.ts`. It bumps `terrain.version` (path and room caches already key on it).
   - This needs the first **terrain change message**: `TerrainPatch { cells: [index, char][] }`, size-capped (e.g. 4096 cells a message) and rate-limited. It is sent to every player only when cells change, never per tick. It is also the hook for any future terraforming.
4. **Rendering**: see "Rendering liquids" below. W1 ships the static bed, shoreline and depth shading; animation can follow in W2.
5. **Perf**: bake time of the liquid layer on a 160x160 map with large lakes (measure; set a budget about 5x measured in a client test), and the existing perf tests unchanged.

**W2. Liquids on maps**

1. **Generator**: lakes, rivers, lava pools and void chasms as new `TerrainLayout` options or a `liquids` field on `MapDef`. They are drawn after rock and after every existing random draw, so existing maps and their RNG order are unchanged (test: encode every existing map before and after).
   - Mirrored like rock.
   - The connectivity step (`flood`) treats anything a wheeled unit cannot cross as a wall, so every base still reaches the centre on wheels.
   - Depth follows distance from the shore (the `computeHeights` BFS, run inward over liquid).
2. Two or three new maps that use them. Campaign maps: author them in the level editor (`?editor`, dev builds only).
3. `depthAt` in the API, the manual and `design-docs/gameplay/game.md`; changelog entry.
4. Bots (`ai.ts`, `bot.ts`): base and expansion placement already go through `footprintFree`; check that harvest fields across water do not strand harvesters (the path ends at the nearest reachable cell).

**W3. Hover and amphibious motors**

1. New motor parts, for example `motor.hover` (shallow and deep water at full speed; can cross lava, see W5; light hulls only, high `use`) and `tracks.amphibious` (deep water slowed, heavier).
   - New stat `wade` in `deriveStats` (`blueprint.ts`), the deepest band the unit may enter.
   - Mixing rules like legs (`blueprint.ts:214`).
   - Designer stats row (`DesignTab.ts`).
2. `Mobility` gains `wade`. `fits`/`enterable` take it into account. The room cache (`Terrain.roomFor`, keyed by climb today) is keyed by `(climb, wade)`. Watch the number of keys: each is a full-map pass whenever `version` moves, and every building placed moves it. If that shows in the perf tests, rebuild only the dirty region instead.
3. A unit cannot both climb and wade (legs are not waterproof) unless a later part says so: one less key combination.
4. Flying units never land on liquid (`ensureLanded` already needs walkable; test it).

**W4. Slowdowns** (shallow water for every ground unit, deep water for amphibious)

1. **Measure first**: add a perf case for a corner-to-corner path on a lake map, and a 256-unit order across a river, with `searchWork()` counts before and after. Path planning is already an open item (`REVIEW.md`, Open work 5); do not make it worse unchecked.
2. **Weighted A*** in `findPath`: per-band step-cost multipliers (keep them low and few, e.g. 2x shallow, 3x deep), with the octile heuristic still at open-ground cost so it stays admissible. Searches that touch no liquid cost the same as now.
3. **Smoothing guard**: `smooth`/`lineWalkable` must refuse a shortcut that enters slower ground than the cells it replaces. Otherwise string-pulling turns a planned detour back into a straight wade.
4. **Movement**: one depth read per moving ground unit per tick, as with `CLIMB_SPEED_PERMILLE`. Per-band, per-motor speed permille constants in `rules.ts`.
5. Rebalance check: harvester round trips on maps with shallow fords.

**W5. Lava and void extras**

- Hover units over lava take heat damage (one `sim.damage` per hover unit on lava every few ticks; cap and cost like the flame burn).
- A unit pushed or stranded on lava by a dev paint or terraforming dies.
- Lava glows at night through the shared glow pool.
- Flames do not burn on water and burn longer on lava edges (optional).
- Rain feeds shallow water visuals only (no gameplay).

