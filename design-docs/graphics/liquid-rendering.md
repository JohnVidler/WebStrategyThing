# Rendering liquids

_Moved from `PLAN.md` on 2027-01-01._

### Rendering liquids

Follows `STYLE.md` (add a "Liquids" section there when W1 lands). Everything static is baked once per map (and re-baked only for a `TerrainPatch`, just the patched region if a full re-bake is too slow). Nothing is rebuilt per frame.

**Smooth edges (the waterline and lavaline)**:

- Treat each cell centre as a sample of a liquid field (1 inside a liquid of that band or deeper, 0 outside). Run marching squares on the dual grid (corners at cell centres) at threshold 0.5, with linear interpolation. Straight shores then fall exactly on the cell boundary, and diagonal shores cut corners instead of stair-stepping.
- Then 2 iterations of Chaikin corner-cutting on each closed outline, so shores read as curves. A single-cell pool becomes a small round pond, not a diamond.
- `contours.ts` already does marching squares; reuse its approach and keep the new code in a client-only `liquids.ts` that Node tests can drive (outlines are plain number arrays; Pixi only in the renderer).
- Test: every liquid cell centre is inside its outline, every dry cell centre outside, and outlines are closed and do not self-cross on the generator's maps.

**Depth shading**:

- One outline set per depth level, drawn shallowest first as translucent fills, so water darkens step by step towards the middle (-1 pale teal over sand, down to deep blue at -5) and the steps blend rather than band.
- Each deeper level's outline is pulled in a fraction of a tile by the smoothing, so the tiers do not share edges.
- Lava runs dark crust at -6, through orange, to a bright yellow-white core at -8.
- Void is near-black with a cold gradient into the drop.

**Soft shore**:

- On the dry side, a wet-ground band: 2 or 3 strokes of the shoreline at falling alpha and growing width, like the soft flame sprites rather than one hard line.
- On the liquid side, a pale foam line for water, a dark cooled-crust rim with a hot inner line for lava, and a crumbling light rim for void.
- Where rock meets liquid, the rock's wall outline is kept, so cliffs over water still read as walls.
- Open-ground grid lines and `contours.ts` lines skip liquid cells.

**Animation** (cheap, capped, off with Reduce motion, extras behind the Fancy weather setting):

- Water: pooled soft highlight sprites drifting with `state.wind`, spawned only over visible water cells (cap about 60, like `SOFT_CAP`), and a slow alpha "breathing" of the foam line (one alpha write per frame).
- Lava: a slow pulse of the core layer's alpha, plus pooled bubbles that swell and pop (cap about 30).
- Rain: ripple rings on water instead of splashes (`precipitation.ts`).
- Units in shallow water: a pooled wake ring under moving ground units; hover units a spray.
- Under Reduce motion everything is static: no drift, pulse, bubbles or wakes.
- Liquids sit in the ground layer, under units, the night tint and fog, like rock.

**Option if the CPU outlines show artefacts at high zoom**: a single fragment shader over a cell-resolution depth texture with linear filtering and a `smoothstep` at the shore. It gives resolution-free edges, depth ramp and animation in one draw call, but it would be the project's first custom shader (check the WebGL and WebGPU renderers both). Not the first choice; only with a measured reason.

