# Power Up

## Executive summary

Link your buildings, get through a night, and keep units charged. Power is the least familiar part of the game, so it has a mission to itself.

- There are no enemies, and it cannot be lost.
- A Scout built at the outpost is the proof that it has power, because a mission cannot read energy directly.
- Rescuing the stranded Scout is optional, but the mission waits until it is saved or lost.

Level file: `campaigns/training/maps/03-power-up.json`, built from `scripts/tutorial/m3.mjs`.

## Objectives in the mission

- `read`: Open the Energy list
- `link`: Build a Power Pylon between the base and the outpost
- `proof`: Build a Scout at the outpost
- `steam`: Build a Steam Plant on the vent
- `turbine`: Build a Wind Turbine
- `storage`: Build a Small Energy Storage
- `pad`: Build a Charging Pad at the outpost
- `rescue`: Rescue the stranded Scout (optional)

## Dialog, in script order

| File | Trigger | Opens with |
| --- | --- | --- |
| [00-briefing.md](00-briefing.md) | Before the mission | Briefing |
| [01-welcome.md](01-welcome.md) | `Start` | That outpost is ours, and it's gone dark. Select its factory, and order a Scout. |
| [02-tully-lights.md](02-tully-lights.md) | `Every, { ticks: 5 }` | The lights are back on. Best sound in the world, that electrical hum. |
| [03-stranded.md](03-stranded.md) | `Timer, { ids: [1] }` | A Scout's gone flat. Select a charged unit, and send it to the flat one to share some energy. |
