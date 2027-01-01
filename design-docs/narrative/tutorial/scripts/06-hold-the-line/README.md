# Hold the Line

## Executive summary

Defend the ridge beacon with turrets, repairs and flak. Three waves come, each after the lesson that prepares for it, or after a long wait.

- Losing the beacon or the headquarters loses the mission.
- The waves are smaller than first planned. The last one brings Rocket Trucks, which flak answers.

Level file: `campaigns/training/maps/06-hold-the-line.json`, built from `scripts/tutorial/m6.mjs`.

## Objectives in the mission

- `turrets`: Build two Laser Turrets in the gap
- `protect`: Protect the beacon
- `repair`: Build a Repair Drone
- `flak`: Build a Flak Turret near the gap

## Dialog, in script order

| File | Trigger | Opens with |
| --- | --- | --- |
| [00-briefing.md](00-briefing.md) | Before the mission | Briefing |
| [01-welcome.md](01-welcome.md) | `Start` | That beacon guides every pod on this range. The drones want it gone. |
| [02-beacon-lost.md](02-beacon-lost.md) | `Every, { ticks: 10 }` | Control to all units. The beacon is gone. We're calling off the mission. |
| [03-wave-one.md](03-wave-one.md) | `Timer, { ids: [2] }` | Commander, this is Control. We're tracking contacts, and they're heading for the gap. |
| [04-wave-two.md](04-wave-two.md) | `Timer, { ids: [4] }` | Control here. More contacts on the scope, Commander. This group's larger. |
| [05-wave-three.md](05-wave-three.md) | `Timer, { ids: [6] }` | Commander, explosion at the east wall! They've opened a second way in. |
| [06-beacon-hit.md](06-beacon-hit.md) | `Damaged, { unit: U_RIDGE_BEACON }` | Commander, your beacon is under fire. |
| [07-turrets-hint.md](07-turrets-hint.md) | `Timer, { ids: [1] }` | Turrets need power. Build them near a pylon, inside the outline. |
| [08-repair-hint.md](08-repair-hint.md) | `Timer, { ids: [3] }` | Click your headquarters, open Build Units and choose Repair Drone. |
| [09-flak-hint.md](09-flak-hint.md) | `Timer, { ids: [5] }` | Select Tully, choose Flak Turret and place it inside the outline. |
