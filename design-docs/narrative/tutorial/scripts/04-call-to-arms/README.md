# Call to Arms

## Executive summary

Build a force, gather it, and take a drone outpost. This is the first mission that can be lost, by losing the headquarters.

- The outpost's turrets are weakened, so two Tanks and six Scouts can win from any side.
- Players who attack early with a large group are allowed to win.

Level file: `campaigns/training/maps/04-call-to-arms.json`, built from `scripts/tutorial/m4.mjs`.

## Objectives in the mission

- `factory`: Build a Light Factory
- `muster`: Gather six Scouts at the muster ground
- `attack`: Stop the attack
- `vehicle`: Build a Vehicle Factory
- `tanks`: Build two Tanks
- `outpost`: Destroy the drone outpost

## Dialog, in script order

| File | Trigger | Opens with |
| --- | --- | --- |
| [00-briefing.md](00-briefing.md) | Before the mission | Briefing |
| [01-welcome.md](01-welcome.md) | `Start` | The drones have dug in to the south east. We're going to dig them out. |
| [02-tully-factory.md](02-tully-factory.md) | `Every, { ticks: 5 }` | There. Still smells of paint. |
| [03-group.md](03-group.md) | `Every, { ticks: 5 }` | Now make them a group. Select all six and give them a number, to call them from anywhere. |
| [04-seven-early.md](04-seven-early.md) | `Every, { ticks: 5 }` | The scheduled attack has concluded early. |
| [05-grist-turrets.md](05-grist-turrets.md) | `Every, { ticks: 5 }` | They've got turrets. Course they do. |
| [06-grist-two.md](06-grist-two.md) | `Every, { ticks: 5 }` | Two of us. Luxury. |
| [07-assault.md](07-assault.md) | `Every, { ticks: 5 }` | Time to finish this. Charge up, select your Tanks and Scouts, and attack-move into the outpost. |
| [08-early.md](08-early.md) | `Every, { ticks: 5 }` | Early. Bold. Carry on, then, and destroy every turret and drone in there. |
| [09-seven-outpost.md](09-seven-outpost.md) | `Every, { ticks: 5 }` | Outpost lost. It has been removed from the inventory. |
| [10-contacts.md](10-contacts.md) | `Timer, { ids: [2] }` | Commander, this is Control. We're tracking contacts on the road. It's a small group, heading your way. |
| [11-tanks.md](11-tanks.md) | `Timer, { ids: [4] }` | Next, Tanks. They outrange turrets. Have Tully build a Vehicle Factory, then order two Tanks from it. |
| [12-factory-hint.md](12-factory-hint.md) | `Timer, { ids: [1] }` | Select a Builder, choose Light Factory, and place it near your other buildings so it has power. |
| [13-muster-hint.md](13-muster-hint.md) | `Timer, { ids: [3] }` | Scouts waiting at the factory? Select them and right-click the outlined ground. |
| [14-attack-hint.md](14-attack-hint.md) | `Timer, { ids: [7] }` | Select your Scouts, press [key orderAttack], then click the drones on the road. |
| [15-tanks-hint.md](15-tanks-hint.md) | `Timer, { ids: [5] }` | Build a Vehicle Factory near your other buildings, then queue two Tanks in it. |
| [16-tanks-hint.md](16-tanks-hint.md) | `Timer, { ids: [6] }` | Build a Vehicle Factory near your other buildings, then queue two Tanks in it. |
| [17-hq-lost.md](17-hq-lost.md) | `Every, { ticks: 5 }` | Control to all units. Headquarters is lost. We're calling off the mission. |
