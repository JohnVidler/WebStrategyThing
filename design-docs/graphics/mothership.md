# The mothership

Reference for anything that shows the ship, from outside or in. The drawing below is made from the ship's real mesh, so it is what the game draws.

![Blueprint: top and side views, sections through the pod bay and the spin habitat](mothership-blueprint.png)

## Where things are

Ship space is in ship pixels: x towards the bow, y to starboard, z up, with the spine at y = 0. One pixel is 0.085 m (`METRES`), which makes the habitat's floor feel half a g at the menu's 18-second turn.

| Part | Place | Size |
| --- | --- | --- |
| Whole ship | bow at x 3130, engine bells at x -3200 | 538 m long, 131 m across at the widest |
| Drop pod | two rows a side, numbered 1 up on the hull | 21.8 x 12.8 x 7.8 m |
| Pod bay control cabin | on a tower over the spine at x -640, floor 17 m above the inner pods' roofs, station 2 on the drawing | window faces starboard |
| Cradles below it | pod 23 (inner, always there), pod 24 (outer, comes and goes) | |
| Spin habitat | turns about the spine at x 1320 | floor of the ring tunnel 38 m from the axis, tunnel 4.4 m wide |
| Command deck | in the armoured fore section under the command tower, x 2270 | no windows |

The numbers live in `packages/client/src/mothership/plan.ts` (rooms and scale), `model.ts` (hull) and `spinner.ts` (habitat). Take places from there, never from the picture.

## The pod and the units it serves

![Blueprint: the drop pod from above, below, the side and both ends](pod-blueprint.png)

![Blueprint: eight ground units in plan, side and front view, and all of them beside the pod at one scale](units-blueprint.png)

The units' sizes in metres follow from the pod: in a match it is 5.7 tiles long, for an HQ 3 tiles wide, so a tile is 3.8 m. Sizes are over everything, masts and barrels included. Amber crosses mark where turrets, dishes and legs are mounted.

## What you see from each room

- **Ring**: the windows face astern, along the spine and the pods. As the ring turns the planet, open space and the ship itself go past. The planet is always below the ship (-z).
- **Pod bay**: from the spine down and out to the starboard edge: pod 23, the walkway, pod 24, the outboard rail, then the planet's limb. With pod 24 away the planet shows through its cradle, and the pod is seen falling towards it.

## Using it

- Draw the ship from any place with `OutsideView` (`outside.ts`). It uses the menu's mesh, paint and lights. Ask for `{ closed: true, detail: true }`: undersides are built, and pods get rails, ladders and hatches that never change their outline.
- **After changing the ship, the pod or a unit, print its drawing again** (`packages/client/src/blueprint/`; in a dev client open the same address):
  - `node scripts/page-shot.mjs blueprint.html design-docs/graphics/mothership-blueprint.png 4200 2960`
  - `node scripts/page-shot.mjs "blueprint.html?sheet=pod" design-docs/graphics/pod-blueprint.png 4200 2960`
  - `node scripts/page-shot.mjs "blueprint.html?sheet=units" design-docs/graphics/units-blueprint.png 4200 2960` (the units printed are the list at the top of `unitSheet.ts`)
- **Loading screen pictures** are 16:9 blueprints of the same models (`blueprint/backdrops.ts`, drawn clear of the box in the middle). Print them all with `node scripts/page-shot.mjs "blueprint.html?sheet=backdrops" packages/client/src/backdrops/x.webp 2560 1440`, then take the `x-` off the file names. A new one also goes in the list in `packages/client/src/backdrops.ts`.
- Rooms with windows are printed separately from the view, so they need no new picture when the ship changes. See `tools/briefing/README.md`.
