# Graphics

## Executive summary

Matches are drawn as solid industrial hardware, in the style of the mothership on the main menu. Units and buildings are 3D models assembled from the parts in a player's design, so any legal design has a look of its own. This replaced the old flat art on 2026-12-26.

**Key points**

- The ground is still a flat, square grid. Height only moves things up the screen, so picking, fog and overlays work as before.
- There are three levels of detail: full models close up, simple models further out, then flat icons. Below that, icons are grouped.
- Damage is visible: parts that break in the game disappear from the model.
- Without WebGL2 the game falls back to the old drawing.
- Briefing rooms, blueprints and loading pictures all come from the ship's real model.

**Decisions**

- **Tilt is 0.35**, and the owner's colour covers about a third of what shows from above, on large panels rather than as a tint (2026-12-26).
- **Damaged units lose whole parts.** Nothing is bent or torn, and identification marks stay (2026-12-26).
- **Firefox is the main browser to measure in**, then Chrome. Targets in Firefox: 6 ms a frame at the start view, 10 ms in a battle.
- **One graphics context per match**, shared with PixiJS, because copying between contexts was too slow in Firefox.
- **Power cables become plain straight lines** where units are drawn as icons (2026-12-26).
- **Liquid shorelines are smoothed when drawn**, but the rules stay per cell.

**Open**

- Ask players again whether units are easy to tell apart.
- Renderer costs in big fights: effects drawn off screen, textures made mid-fight, and memory churn on every frame.
- Small leftovers: old drawing code, a too-dark damaged Laser Turret, and crystal ground at far zooms.

## Stack

- **PixiJS v8** (WebGL/WebGPU, 2D) draws the match: `packages/client/src/renderer.ts`.
- **`client/src/gfx/`**: 3D models built from parts, drawn with an oblique tilt through WebGL2, with three levels of detail and icons.
- **`client/src/mothership/`** and **`client/src/briefing/`**: the menu's ship and the briefing rooms.
- **`client/src/art.ts`**: turns a design's part list into its look.

## Documents

- [GRAPHICS_PLAN.md](GRAPHICS_PLAN.md): art style, decisions, renderer interface, levels of detail
- [liquid-rendering.md](liquid-rendering.md): water, lava and void drawing
- [mothership.md](mothership.md): the ship, pod and units, with blueprints
- [Style guide](../ui/STYLE.md): colour, motion, day and night, map features, briefing rooms
- [tools/briefing](../../tools/briefing/README.md): briefing room pictures
- [Issues](issues.md)
