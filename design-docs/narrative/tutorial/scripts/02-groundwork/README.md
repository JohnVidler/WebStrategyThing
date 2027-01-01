# Groundwork

## Executive summary

Harvest matter, store it, and get more of it. The lesson is that more Harvesters, closer to a silo, bring in more.

- There are no enemies, and it cannot be lost. A player who runs short of matter is given some.
- The base starts with its own silo, so Harvesters do not go to the rich field before the player sends one.

Level file: `campaigns/training/maps/02-groundwork.json`, built from `scripts/tutorial/m2.mjs`.

## Objectives in the mission

- `grow`: Have three Harvesters
- `look`: Send Tully to the eastern field
- `silo`: Build a Resource Silo beside the rich field
- `reassign`: Move a Harvester to the rich field
- `bank`: Harvest 1500 matter in all

## Dialog, in script order

| File | Trigger | Opens with |
| --- | --- | --- |
| [00-briefing.md](00-briefing.md) | Before the mission | Briefing |
| [01-welcome.md](01-welcome.md) | `Start` | Everything out here is built from matter, and matter comes out of the ground. |
| [02-grow-done.md](02-grow-done.md) | `Every, { ticks: 5 }` | Three. Now we're getting somewhere. |
