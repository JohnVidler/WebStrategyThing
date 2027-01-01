# The Citadel

## Executive summary

The final assault, for players who fought on. They must destroy both the Citadel's core, behind four gates guarded by turrets, and the fragment's forces in the far corner.

- The two targets can be destroyed in either order.
- The player then chooses to open or seal the partitions. Each choice has its own closing line.
- No parts are limited: the last mission uses the full kit.

Level file: `campaigns/storyline/maps/03-the-citadel.json`.

## Objectives in the mission

- `core`: Breach the Citadel: destroy its core
- `fragment`: Destroy the fragment's forces

## Dialog, in script order

| File | Trigger | Opens with |
| --- | --- | --- |
| [00-briefing.md](00-briefing.md) | Before the mission | Briefing |
| [01-briefing.md](01-briefing.md) | `Landed, { faction: F_YOU }` | This is the last of it, Commander: the Citadel core at the centre, and the fragment in the far corner. Four gates, four ways in. |
| [02-gates.md](02-gates.md) | `Timer, { ids: [1] }` | Every gate is covered by a turret pair. Whichever you choose, they get the first shot. |
| [03-raid.md](03-raid.md) | `Timer, { ids: [2] }` | The fragment is sending everything it has: the raiders are heading for your drop site. |
| [04-breach.md](04-breach.md) | `Entered, { region: R_COURT, faction: F_YOU }` | You are inside the walls. The core is in the courtyard. |
| [05-core-down.md](05-core-down.md) | `Destroyed, { unit: U_CITADEL_CORE }` | The Citadel core is silent. Now finish the fragment. |
| [06-prompt.md](06-prompt.md) | `Destroyed, { faction: F_THE_FRAGMENT }` | It is over, Commander. The network is yours to set: open the partitions, or seal them for safety? |
| [07-prompt.md](07-prompt.md) | `Destroyed, { unit: U_CITADEL_CORE }` | It is over, Commander. The network is yours to set: open the partitions, or seal them for safety? |
| [08-open.md](08-open.md) | `PlayerChoice, { choice: 1 }` | Open, then. Everything the fragments hoarded will flow again. It will be loud for a while. |
| [09-seal.md](09-seal.md) | `PlayerChoice, { choice: 2 }` | Sealed. Quiet, and safe, and each fragment on its own. Perhaps that is wiser. |
