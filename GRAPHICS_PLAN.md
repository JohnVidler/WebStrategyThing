# Graphics update: brief and plan

Branch `graphics-update`. Goal: units, buildings and terrain drawn in the style of the menu's mothership and drop pod. This file is the whole brief for an agent working on it: **you do not need `PROGRESS.md`, `TODO.md`, `PLAN.md` or `STYLE.md`** (the coordinating session keeps those), nor the big `renderer.ts` unless your task names it.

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
- Pictures: `node scripts/gfx-shots.mjs OUT_DIR "sheet=NAME&ppt=48&tilt=0.35&day=1&w=960&h=640" ...`. This is the only way to start Chrome; pass several shots per run. Never write in `/Applications` or install software.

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

## Steps

1. **Foundation**: scene renderer, review page, screenshot script.
2. **Style review**: done, agreed 2026-12-26.
3. All modules, chassis and buildings, levels of detail and icons: built 2026-12-26, under review. Step 3b (second review) built 2026-12-26, under review. Left over: the badly damaged Laser Turret is too dark to read as a turret; loose pieces of small units are tiny; the bumps on generated outcrops come from the map generator; crystal ground has no coarse version.
4. In the match: replace the unit sprites and the terrain backdrop in `renderer.ts`; measure the frame time; keep a fallback without WebGL2.
5. Designer previews, build menu icons and the manual's pictures.

## Working rules for agents

- Work only in the worktree you are given. Commit there with a short message; never push.
- Read only the files your task names, and only the parts you need. Look at few screenshots, small ones, one contact sheet rather than many pictures.
- Before finishing: `npm run typecheck -w @wst/client` and the client tests you touched (`npx vitest run packages/client/test/<file>`), not the whole suite.
- Final report under 150 words: what exists, how to run it, image paths, what is weak or unverified. No code listings.
