# Water, lava and void

_Moved from `PLAN.md` on 2027-01-01._

**As built (2026-10-30):**

- Shallow water is wadable by every ground drive (`DEFAULT_WADE` 2), amphibious reaches 5, hover 8.
- Path cost was measured first (`PROGRESS.md`): a corner-to-corner search on the river map costs 2716 cells against 2527 for a dry map of the same size, so no extra mitigation was needed. `perf.test.ts` has a budget for it.
- Generator: `LiquidSpec` has `lakes`, `lava`, `chasms`, `rivers`, `bridges` and `free`. `free` scatters bodies over the whole map instead of mirroring them (the user asked for asymmetric maps; what matters is that bases are joined). Rivers are never mirrored and are crossed by dry bridge strips, not shallow fords. Connectivity is checked from the first base, not the map centre (the centre can be a river), and only carves a dry corridor where a base is cut off. Since 2026-11-16 the maps use mirrored (not `free`) liquids so every corner is equal, apart from Twin Rivers.
- Scripts: `depthAt`, `wade`, `escapeX`/`escapeY` calls, a `LeaveLava` block, and starter classes Skimmer (hover), Amphibian and Wader (amphibious). Bots and the horde add a hover Skimmer on a map with liquid; dry maps are unchanged (checked against the old generator on 88 map and seed pairs).
- Dev tools: a `terrain` command (paint radius 0 to 20 at the target) and a `terrainPatch` server message (cells as index and signed elevation, at most 4096 a message), on a new Terrain tab.
- Not built: flames burning longer on lava edges, rain ripples on water, flames not burning on water, hover spray, a minimap mark. Old routes of units already walking do not re-plan after a dev paint until they get stuck.

**Open follow-ups:** bridges are only dry strips (no bridge art, and nothing a player can build or destroy: a buildable or breakable bridge would be a gameplay feature of its own); hover and amphibious unit art is a plain larger hull (`art.ts`), and the numbers (costs, speeds `WADE_SPEED_PERMILLE`, lava damage, the 5 per tier heat) are first guesses to tune by playing; bots field Skimmers but do not use Waders or Amphibians for harvesting or assault; the player-like AI (`ai.ts`) does not know liquids; a sound for wading or lava; `Terrain.roomFor` is keyed by climb and wade, so a hover or amphibious big hull adds one more full-map pass whenever buildings change (no such unit exists yet; watch it if one does).

Why: the map is rock or open ground. Liquids add terrain that slows or blocks ground units without blocking sight or shells, and gives hover and amphibious motors a reason to exist. Performance analysis (2026-10-30): per-tick and per-frame cost is negligible (one byte read per moving ground unit, as the legs slowdown already does in `movementSystem`; the bed is drawn once per map). The real costs are (a) pathfinding once some cells are slow rather than blocked, and (b) the many places that read `passable === 1` as "open ground at height 0" (82 uses in 23 files).

**Decisions (agreed 2026-10-30):**

- **Elevation is one signed scale per cell**: 1..9 rock (unchanged), 0 dry ground, below 0 liquid, with the kind fixed by depth band:
  - -1, -2 **shallow water**: ground units may enter, slowed. Hover at full speed.
  - -3 to -5 **deep water**: blocked for ground units unless amphibious or hover.
  - -6 to -8 **lava**: blocked for every ground unit; hover may cross but burns.
  - -9 **void**: flying units only.
  - Tradeoff accepted: no shallow lava or shallow void. If that is ever wanted, add a separate liquid-kind byte layer (about 25 KB on the largest map; no speed cost) instead of stretching the scale.
- **In memory**: a new `Terrain.depth: Uint8Array` (0 dry, 1..9 = the bands above) beside `heights`, rather than turning `heights` into an `Int8Array`, so rock code is untouched. `elevationAt(x, y)` returns the signed value.
- **`passable` keeps meaning "dry open ground"** (1 only at height 0, depth 0). So every existing check that does not know about liquids is conservative: it treats liquid like rock, i.e. blocked. Only the places that must tell rock from liquid change.
- **Wire form**: still one character per cell, sent once. '0'-'9' as today; depth 1..9 as 'a'-'i'. `Terrain.decode` clamps unknown characters to '0' as it does now. Server and client ship together, so no version flag is needed.
- **Player programs**: `heightAt(x, y)` keeps its 0..10 contract (liquid reads 0) so existing programs keep working. New `depthAt(x, y)` returns 0..9 (0 dry). Document in `api.ts` and the manual that "height 0" no longer means "you can stand there".
- **Gameplay is per cell; drawing is smoothed.** A drawn shoreline may cut a corner by at most about 0.35 tile, but every liquid cell's centre is drawn as liquid and every dry cell's centre as dry (tested).
