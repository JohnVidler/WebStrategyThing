# Graphics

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
