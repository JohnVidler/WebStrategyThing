# Briefing room pictures

Prints the empty rooms the briefing is set in. The client adds everything that moves: the view from the windows, sunlight, screens and text (`packages/client/src/briefing/`).

- Room shapes and materials: `packages/client/src/briefing/rooms/*.glsl`, shared with the client, which casts the ring's sunlight against the same shapes. Cameras: `cameras.json` beside them. Lamps: `rooms.js` here.
- `node tools/briefing/shoot.mjs render ring 16 960 540`: a quick look, to `out/rooms/ring.png`.
- `sh tools/briefing/finals.sh`: prints all of them at full size for the client (about five minutes; it uses the graphics card hard).
- After changing a room's shape or camera, print it again: the client's sunlight and view must match the picture.
- See the result in a dev client at `/briefing.html`, or `node scripts/page-shot.mjs "briefing.html?shots" out.png` for stills (`shots=ring` for one room, `bare` for no interface). `briefing.html?time` measures how long a frame takes.

The pictures hold light, not finished colour: a quarter of the linear light, gamma 2.2, with clear glass left transparent. `roomScene.ts` adds the layers and develops them.
