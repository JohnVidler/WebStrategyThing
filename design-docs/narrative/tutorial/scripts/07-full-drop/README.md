# The Full Drop

## Executive summary

A real match, start to finish. A pod lands, the Builder raises the base, and the player wins or loses without step-by-step help.

- This is the first mission against a computer player, set to its easiest level. It does not attack for the first five minutes.
- Losing the headquarters loses the mission, and this mission cannot be skipped.
- A few extra units are available to discover.

Level file: `campaigns/training/maps/07-full-drop.json`, built from `scripts/tutorial/m7.mjs`.

## Objectives in the mission

- `destroy`: Destroy the drone base
- `hq`: Keep your headquarters standing
- `harvesters`: Optional: have six Harvesters
- `silo`: Optional: claim the centre with a silo

## Dialog, in script order

| File | Trigger | Opens with |
| --- | --- | --- |
| [00-briefing.md](00-briefing.md) | Before the mission | Briefing |
| [01-pip-down.md](01-pip-down.md) | `Landed, { faction: F_YOU }` | Pod down! We're down! |
| [02-hq-lost.md](02-hq-lost.md) | `Every, { ticks: 10 }` | Control to all units. Headquarters is lost. We're calling off the mission. |
| [03-hq-hit.md](03-hq-hit.md) | `Damaged, { unit: U_HQ }` | Commander, your headquarters is under attack! |
| [04-pip-found.md](04-pip-found.md) | `Seen, {}` | Found them. That's... a lot of lights. |
| [05-players-hint.md](05-players-hint.md) | `Destroyed, {}` | The Players table, top right, shows how both sides are doing. |
| [06-more-harvesters.md](06-more-harvesters.md) | `Timer, { ids: [1] }` | Matter first. Order a couple more Harvesters from your HQ, and they'll pay for themselves. |
| [07-no-factory.md](07-no-factory.md) | `Timer, { ids: [2] }` | You'll want a factory before they come looking. Have your Builder put up a Light Factory. |
| [08-no-army.md](08-no-army.md) | `Timer, { ids: [3] }` | Quiet won't last. Order some Scouts or Tanks, and keep them near your HQ. |
| [09-pip-corner.md](09-pip-corner.md) | `Timer, { ids: [4] }` | Has anybody looked in the far corner? I could look in the far corner. |
| [10-docs-hint.md](10-docs-hint.md) | `Timer, { ids: [5] }` | Docs opens the Manual at any time. |
| [11-seven-building.md](11-seven-building.md) | `Destroyed, { faction: F_TRAINING_DRONES, class: C_HQ }` and 17 more | A building is missing. Please return it. |
