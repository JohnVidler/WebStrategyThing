# Graphics update: brief and plan

Branch `graphics-update`. Goal: units, buildings and terrain drawn in the style of the menu's mothership and drop pod. This file is the whole brief for an agent working on it: **you do not need `PROGRESS.md`, `TODO.md`, `PLAN.md` or `STYLE.md`** (the coordinating session keeps those), nor the big `renderer.ts` unless your task names it (and then only the parts you need: it has 5,000 lines).

## The style

Source of truth: `packages/client/src/mothership/` (`builder.ts` the mesh builder, `pod.ts` the best small example, `shaders.ts` the hull shader).

- Solid industrial hardware built from flat, convex, chamfered blocks. Dark ink rim on each face, one lit edge towards the sun (up and to the left of the screen), real cast shadows.
- Muted greys (`0xaab4c2` white, `0x8b95a5` steel, `0x20262e` dark), hazard gold `0xc9a227`, small glowing accents. Surface patterns (plates, ribs, hazard, tubes) instead of textures.
- Worn, functional, nothing floating: every piece touches the rest. No smooth blobs, no neon outlines.
- The owner's colour is on large, clearly seen panels (about a third of what shows from above), never a tint over everything. Friend or foe must be obvious at the smallest zoom.
- Units must read at 24 px per tile (silhouette, colour, gun direction), look good at 48 and hold up at 120.

## Decisions

- **View**: an oblique projection. The ground stays the square, undistorted grid it is now, and height moves a point up the screen: `screen = (x, y - z * tilt)`. Picking, fog, overlays and liquids keep working unchanged, and south-facing walls show. For one screen point the higher `z` is always nearer, so depth is just `z`. `tilt` is a parameter (0 = straight down); the user chose **0.35** (2026-12-26).
- **Model space**: 100 units to a tile, `x` forward, `y` right, `z` up, ground at `z = 0`. Buildings: the footprint's middle at the origin.
- **Sun** fixed on the screen as in `mothership/ship.ts` (`SUN`), so a turning unit is relit, not rotated as a picture.
- **Models are assembled from parts.** The input is a design's part list through `lookOf(parts)` in `art.ts`; any legal combination must give a sensible model. Pure functions of their input (no DOM, no `Math.random`), testable in Node. Moving pieces (turret, dish, rotor blades) are separate meshes with a pivot.
- **Owner colour** is applied when drawing, so one mesh serves every player.
- New code lives in `packages/client/src/gfx/`. The mothership's own look must not change. No new dependencies.
- Budget: about 1,500 triangles for a light unit, 4,000 for a colossus or a 3x3 building. A match may show several hundred units at 60 fps, so draw instanced.

## The renderer (step 1, done)

Import from `packages/client/src/gfx/scene`. Example: `gfx/sheets/pod.ts`.

- `mesh((m) => ...)` gives a mesh made with `MeshBuilder` (`../mothership/builder`); `Surface` is re-exported; `colour: team(shade <= 1)` is the owner's colour.
- `scene.add(mesh, { pattern?, glows?: { at, colour, radius, power? }[], castShadow? })` returns a model id. `pattern`: model units per pattern unit, below 1 is finer.
- `scene.draw(cssW, cssH, { x, y, ppt, tilt }, instances, { count?, day? })`. `GfxScene.create(canvas?)` may return undefined (no WebGL2).
- `Instance { model, x, y, z, heading, team, scale?, brightness?, lights? }`: x, y, z in tiles; heading 0 is right, clockwise.
- `placeChild(parent, pivot, child, turn)` mounts a turret; `project(camera, w, h, x, y, z)` gives screen px.
- A review sheet is `gfx/sheets/NAME.ts`: `export default ((ctx) => { ... }) satisfies Sheet` (type from `../review`). `ctx`: `scene, ppt, tilt, day, width, height, view(l, t, w, h, camera, instances, day?), label(l, t, text), labelAt(camera, x, y, z, text)` (`labelAt` assumes a view that fills the page).
- Pictures: `node scripts/gfx-shots.mjs OUT_DIR "sheet=NAME&ppt=48&tilt=0.35&day=1&w=960&h=640" ...`. A real match: `node scripts/match-shots.mjs OUT [SCENARIO.mjs]`, with `BROWSER=firefox` for Firefox. These are the only ways to start a browser; pass several shots per run. Never write in `/Applications` or install software.

## Agreed after the first review (2026-12-26)

- Tilt 0.35. The amount of owner colour and the level of detail close up are right, small units included: keep them.
- **Levels of detail**, chosen by pixels per tile (`ppt`), because much bigger maps are planned and menus need the icons too:
  - *full*, from about 36 ppt: the models as reviewed;
  - *simple*, about 14 to 36: under about 200 triangles, same silhouette, owner colour and gun direction, no small fittings;
  - *icon*, below about 14: a flat, bold symbol in the owner's colour that says what the unit is (drive and job), never smaller on screen than about 12 px, with its heading shown. The same icon as SVG serves menus, the build list and the minimap.
  - Switches need a little hysteresis, so nothing flickers at a threshold. Terrain has a coarse version for far zooms.
- To fix: ground a little lighter; night less dark; Scout less cluttered with a clearer gun; Colossus with more surface detail; HQ tower less flat; solar panels must not look like the blue player's colour; steam vent reads as a vent; crisper chasm lips.

## Who owns which files in step 3

| Area | Files in `packages/client/src/gfx/` | Worktree |
|---|---|---|
| Vehicles and all weapon and module meshes | `units/` except `buildings*` | `gfx-units` |
| Buildings | `units/buildings.ts`, new `units/buildings/` | `gfx-buildings` |
| Renderer and terrain | `scene.ts`, `shaders.ts`, `math.ts`, `terrain/` | `gfx-terrain` |
| Levels of detail and icons | new `lod/` | `gfx-lod` |

Never edit another area's files: work round it and say so in the report. Each agent adds its own sheets and test files.

## Second review (2026-12-26): step 3b

The user's requests:
- **Charging pads** charge everything in an area round them, so they should look like a wireless charging antenna, or a set of them.
- **Vehicle rotors** turn so fast that they should be a see-through circular blur, not blades. (Wind turbines keep their blades.)
- **Walls**: towers only on corners, ends and junctions, and now and then at random in a long run; clean sections between.
- **Crystals**: background variants for the spread of crystal ground round each crystal, as the game has now.
- **Damage** must show on every unit and building: fittings broken or replaced by broken ones, and damaged models. Fire and smoke effects alone are not enough.

How damage works: two things together.
- *Shape*: `buildUnitModel(parts, wear)`, `Wear { level 0..3, seed }` in `units/kit.ts`, reaching the builders as `ctx.wear`. Level 1 below about 2/3 health, 2 below about 1/3, 3 a dead wreck. A broken module still works in the game, so it is replaced by a broken version of itself, never just left out; the weapon, drive and owner colour stay recognisable up to level 2. Damage only adds up: what is broken at level 1 is still broken at level 2 for the same seed. Seeds are few (4), so models can be cached.
- *Surface*: `Instance.damage` 0..1, painted by the shader: scorching, lost paint, bare metal, a few hot cracks near 1. Smooth, so it shows between the levels.

Shared stubs are in place: `Wear`, `WHOLE` and the piece kind `blur` in `units/kit.ts`, `ModelOptions.blur` and `Instance.damage` in `scene.ts`. File ownership is as in the table above.

## Third review (2026-12-26): steps 4 and 5

The user's decisions: charging pads use **coils**; building damage is fine as it is; the map generator is left alone; the branch does a **complete transfer** to the new graphics. **Unit damage must change**: no bent, torn or scattered polygons. Parts are blown off or removed entirely, and what is left keeps its clean look and its identification marks.

### 4a. Clean unit damage (`gfx-units`: `units/` except `buildings*`, and `lod/`)

- A damaged vehicle is the whole vehicle **with things missing**, never with things bent, tilted, peeled, dangling or torn. Where something was: a neat, dark, empty mount (a plain recessed plate, at most a few faces). Nothing else is added.
- Two sources, both in `Wear`:
  - `broken?: number`: bit `i` set means `parts[i]` is broken in the game (`Modules.broken`, replicated). That module is gone: gun, dish, mast, battery, cargo bin, arm, armour plate, fitting. **A module that is not broken is always shown whole**, at any health. For a broken motor, part of the running gear goes (a wheel, a rotor, a foot, a run of track), never all of it. A broken chassis shows nothing extra. For a gun, the turret's low ring stays.
  - `level` (from health): trim goes, in an order picked by the seed: side skirts, wheel covers, deck panels, cab roof, stripe, exhaust stacks. It must be seen at 48 ppt at level 1 and be obvious at level 2, but at least half of the owner's colour stays, in one large panel or more. If a hull has too little trim to lose, give the whole model some that suits it, without changing how it looks whole.
- Level 3 (a dead wreck): the bare hull and running gear, upright and in its own shape, no turret, fittings or lights, darkened by the shader. No slump, no warp.
- The rest never moves: a fitting keeps its place whatever else is missing (work out the layout from the whole design).
- `looseParts` should give the pieces that really came off: `looseParts(parts, seed, broken?)`, whole and clean, and big enough to see (small units' pieces were too tiny).
- Surface wear on vehicles is lighter than on buildings: some soot and scratches, no blotches over the owner's colour. `LodUnits` passes a vehicle about half the damage value.
- `LodUnits.unit` takes `state.broken`. Cache by number (no strings or allocation per unit per frame). The simple level drops a broken gun; icons are unchanged. Delete the warping code that is left unused.

### 4b. The match (`gfx-terrain` worktree: `renderer.ts`, new `gfx/match/`, `scene.ts`, `shaders.ts`)

`renderer.ts` keeps its state and effects. A new `gfx/match/` draws ground, crystals, vents, scenery, wreckage, units and buildings with one `GfxScene`, on the scene's own off-screen canvas, uploaded to Pixi as textures. That way every Pixi layer keeps its order and blending.

- **Two pictures from one frame.** *Ground*: everything, shadows included. *Standing*: the same view, but the shader discards what is at or below the ground (`z <= 0.02` tile), and glows are drawn only here. Stage order: ground sprite; then the flat layers (charge zones, ripples, tracks, links, headlight beams); then the standing sprite; then everything else. So marks on the ground go under units and rocks, and the rock masks are not needed. The shadow map is made once for both. Draw them in one task, uploading each before the next is drawn. If the map has nothing flat to show, one picture is enough.
- **The sprites stay as state.** `this.sprites` and their turret, dish and rotor children go on holding position, rotation, visibility and gait (much code reads them), but are not rendered while the scene is on. The match view reads them each frame. This also gives the fallback: without WebGL2, or when `onLost` fires, they are simply shown again, as is the old backdrop. Do not spend per-frame work on hidden shadows, contours, liquids or fields when the scene is on.
- The sprites' rotation 0 is up; a model's heading 0 is right. `tilt` 0.35. The scene's camera is the renderer's `scale`, `offX`, `offY`.
- **Night**: the scene's `day` replaces the multiply layer over the picture. Flat layers, smoke and steam drawn by Pixi need the night tint themselves. Lamps and headlights keep working.
- **State to show**: health as `damage`; `Modules.broken`; owner colour; aim, recoil, walking, spin (stopped without power); stunned, faulty or unpowered (the old tints) by `brightness` and lights; drones 0.7 size. Under construction: `siteModel` with the building growing out of it, cut off at a height by the shader (an instance value), with a bright edge at the cut.
- **Levels of detail**: `pickLevel`, `Clusters` below 6 ppt, `terrainDetail`. A sprite that is not visible is not drawn, and never counted in a group.
- **Heights**: shots, muzzle flashes, beams, shields' centres, health bars, labels and fires must meet the model: move them up the screen by `z * tilt * scale` (`muzzleOf`, `UnitModel.height`). The engine's positions do not change, and picking stays on the ground position with a little allowance upwards.
- **Loose pieces**: when a unit's health crosses a level or a module breaks, throw one or two `looseParts`; on death, all. They tumble in an arc, lie a few seconds, then sink away. A cap of about 60; none with Reduce motion. Falling aircraft (`wrecks.ts`) use the model, with a real height.
- Walls use `wallModel` with the joins (`wallMasks`); `LodUnits` needs a way in for them. Terrain is rebuilt only when `terrain.version` changes, and only what changed if that is slow.
- **Speed**: no new objects per unit per frame. Measure a 256-unit battle before and after.

### 5. Pictures (`gfx-lod` worktree: new `gfx/picture.ts`, `artstudio.ts`, small edits where pictures are asked for)

- `gfx/picture.ts`: one shared off-screen scene (made when first needed, never one per picture: browsers allow few contexts) that returns a design's picture as a canvas or a PNG data URL, given parts, owner colour and size, transparent behind, cropped to the model. Falls back to the old art without WebGL2.
- Used for: the designer's previews, the build list, selection panel and library icons (`iconFor`), the level editor's palette, the placement ghosts in a match, the manual's pictures and the menu background's units. Below about 28 px, use the flat icon from `lod/icon.ts`.
- `iconFor` and `previewImage` in `renderer.ts` belong to this task; the rest of that file belongs to 4b.
- Cached by design, colour and size, with a limit.

### After these

The coordinator merges, runs everything and looks at a real match. Then the old drawing code goes, except what the fallback needs.

## Step 6: speed, first of all in Firefox (2026-12-26)

The user plays in **Firefox**, which is the main browser to support; Chrome second. The first version was unplayable there. Whole frames, graphics card included, on the user's Apple M6 (`BROWSER=firefox node scripts/match-shots.mjs OUT scripts/match-cost.mjs`): start view 22 ms (4 without the upload; old art 3), battle 36 to 40 ms (old art 5 to 6), 2560 px wide 52 ms (old art 4). Copying a WebGL canvas into another context's texture goes through main memory in Firefox. **Targets in Firefox: start view 6 ms, battle 10 ms, 2560 wide 8 ms, and no frame over 25 ms while a match starts, a fight begins or the player zooms.** Always measure in Firefox and in Chrome, one at a time, with nothing else heavy running.

### 6a. One graphics context (`gfx-terrain` worktree: `gfx/scene.ts`, `shaders.ts`, `math.ts`, the drawing half of `gfx/match/view.ts`, `dropPodView.ts`, `mothership/ship.ts`)

- In a match, `GfxScene` draws with **Pixi's own WebGL2 context** (`app.renderer.gl`), into textures of its own that Pixi shows through `ExternalSource` (8.21 has it; update it when the size changes). No canvas, `texImage2D` of a canvas, `readPixels` or `drawImage` in any frame. The review page, pictures and the bench keep a scene on a canvas of its own: the context and target become options of the scene.
- Two targets (ground and standing), multisampled renderbuffers resolved with `blitFramebuffer`; one shared depth buffer; `invalidateFramebuffer` for what is not needed after. Pictures are upside down in a framebuffer: flip in the projection or the sprite, and mind face winding if culling is on.
- Leave the context as Pixi expects it: unbind our vertex array and buffers, restore what we touched (pixel store, blending, depth, colour mask, clear colour, viewport), then `app.renderer.resetState()`. Never delete or bind over Pixi's objects. Draw before Pixi renders, never inside its render.
- Context loss: it is now Pixi's too. Find out what Pixi does on loss and restore, and make the match survive or fall back sensibly.
- The drop pod in a match is a third context, copied every frame of a match's first seconds. It goes the same way.
- Fewer calls: per-instance data in one float texture read by `gl_InstanceID` plus a base uniform (or something as good), so that a model needs no attribute pointers set each pass; per-model numbers (pattern, top) with the instance data; no uniform set twice. Profiles show `vertexAttribPointer` as half of the script time.
- Shadows: a map in steps of 256 px, not the next power of two (4096 is used where 2100 would do), 2048 at the most unless it looks clearly worse; not redrawn when nothing that casts has moved; no work for casters out of reach.
- Standing picture: skip chunks that have nothing above the ground.
- Pixels: the ground's pattern is worked out anew for each pixel each frame. If it still counts after the above, bake it (chunk textures, or a small tiling noise texture instead of hashed noise).

### 6b. No hitches, light frames (`gfx-lod` worktree: `gfx/picture.ts`, `ghost.ts`, `gfx/lod/` insides, `gfx/terrain/model.ts`, the entity half of `gfx/match/view.ts`)

- Nothing heavy inside a frame. Building a model: at most about 3 ms of building a frame, the rest wait in a queue; until the full model is there, draw the nearest one that exists (whole for damaged, simple for full, icon for simple). Build the player's own and the visible designs ahead, in idle time. The same for `looseParts` and `anchorsOf` (which builds a whole model again only to measure it: keep the numbers from the first build).
- Pictures (`iconFor` and the rest) are drawn a few per idle moment, never dozens in a row, and without a synchronous read back or PNG encoding on the main thread where that can be avoided (`toBlob`, or keep the canvas). Callers already wait on a promise.
- Terrain: building the first map in slices or in a worker while the match loads; painting terrain rebuilds only the chunks touched (and their neighbours), not everything (35 ms now).
- `MatchView.entities`/`unit` in a battle: no allocation, no repeated store or map lookups for one unit, no work for what is off screen (cull before `LodUnits`, not after), nothing recomputed that has not changed.

### 6c. Icons sooner, and the weak spots (`gfx-units` worktree: thresholds in `gfx/lod/`, `gfx/units/` except `buildings*`, the effects in `renderer.ts`)

- The user finds that icons come only at extreme zooms: `SIMPLE_FROM` 14 becomes 22, `CLUSTER_BELOW` 6 becomes 9. A match starts at about 28 ppt, where models must stay. Check that icons, groups, arrows, bars and labels still look right at 10 to 22 ppt, where they have not been seen.
- Light damage (level 1) must be seen on Harvester, Hawk and Skimmer at 48 ppt.
- Rail beams, impact sparks, shield hits, and the factory's door and stack effects meet the models (heights as the other effects do with `lift` and `muzzle`).
- Badly damaged Laser Turret: its gun must be made out.

### 6d. Power cables (after 6a and 6b are merged)

The cables come from the `power-cables` branch, merged 2026-12-26. Files: `client/src/cables.ts`, `gfx/match/cables.ts`, `drawLinks` and the flow in `renderer.ts`.

- A mast's height comes from `LodUnits.anchors`, which may be a rough figure until the full model is built: lay the cable again (or wait) when the true height arrives, or its end hangs off the mast.

- Near: the 3D cables and poles as built there.
- Where units are icons (below 22 px per tile): **plain straight lines between the buildings** (the user's decision, 2026-12-26), in the owner's colour. No cable or pole models, bends or poles are drawn there. Energy flow and the selected network must still be readable on the straight lines.
- The glow and moving dots are redrawn as flat graphics every frame for each loaded cable in view: measure in Firefox, and move them into the scene if they cost too much.
- Building cable models must not cause a long frame when a building is placed. Spread the work over several frames, shown as the cable being **laid out** from one building to the other (the user's idea, 2026-12-26): a fixed small budget per frame, finding the route included. Other cables in the same square stay on screen meanwhile. Cables already there at a match's start or after a reconnect appear whole, built behind the loading as 6b does; with Reduce motion a new cable appears whole once it is ready.

## Steps

1. Foundation: done. 2. Style review: done. 3. All models, levels of detail and icons, and 3b: done.
4. Clean unit damage, and the match: done 2026-12-26. 5. Pictures: done 2026-12-26. 6. Speed and weak spots: in progress. 7. After that: remove old drawing code that the fallback does not need.

Left over: the badly damaged Laser Turret is too dark to read as a turret; crystal ground has no coarse version.

## Working rules for agents

- Work only in the worktree you are given. Commit there with a short message; never push.
- Read only the files your task names, and only the parts you need. Look at few screenshots, small ones, one contact sheet rather than many pictures.
- Before finishing: `npm run typecheck -w @wst/client` and the client tests you touched (`npx vitest run packages/client/test/<file>`), not the whole suite.
- Final report under 150 words: what exists, how to run it, image paths, what is weak or unverified. No code listings.
