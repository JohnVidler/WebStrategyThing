# Eyes Open

## Executive summary

Scout the dark, find three beacons, and find what is behind the ridge. The lesson is to look before attacking, and that long-range weapons need a spotter.

- It is always night, so sight is short and solar power gives nothing.
- The spotter must be a Pathfinder, because a Scout sees too little in the dark to watch a turret safely.
- Nothing attacks the player's base.

Level file: `campaigns/training/maps/05-eyes-open.json`, built from `scripts/tutorial/m5.mjs`.

## Objectives in the mission

- `pathfinder`: Build a Pathfinder
- `beacons`: Find the three beacons
- `radar`: Build a Radar Tower
- `spotlight`: Optional: light up the pass with a Spotlight Tower
- `mortars`: Build two Mortar Trucks
- `spotter`: Put a Pathfinder on the overlook
- `camp`: Destroy the drone camp

## Dialog, in script order

| File | Trigger | Opens with |
| --- | --- | --- |
| [00-briefing.md](00-briefing.md) | Before the mission | Briefing |
| [01-beacons-out.md](01-beacons-out.md) | `Start` | Commander, this is Control. Three beacons have gone silent, and we can't see why from up here. |
| [02-pip-quick.md](02-pip-quick.md) | `Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });` | Ooh, it's quick. Not as quick as me. Is it? |
| [03-beacons.md](03-beacons.md) | `Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });` | Now find those three beacons. Send a scout to each marker, and stay clear of the patrols. |
| [04-radar.md](04-radar.md) | `Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });` | Radar finds what you can't see. Have your Builder put up a Radar Tower near your base. |
| [05-seven-radar.md](05-seven-radar.md) | `Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });` | A radar has been detected. Hello. |
| [06-spotter.md](06-spotter.md) | `Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });` | Now they need eyes. Send a Pathfinder to the overlook, and keep it there to watch the pass. |
| [07-eyes-on.md](07-eyes-on.md) | `Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });` | Eyes on. Now select your Mortar Trucks, and send them at the turret on the pass. |
| [08-next-gun.md](08-next-gun.md) | `Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });` | That's one gun. Move your eyes up, then your trucks, and do it again until the camp's gone. |
| [09-seven-found.md](09-seven-found.md) | `Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });` | Search complete. The source was you. |
| [10-pip-one.md](10-pip-one.md) | `Seen, {}, (id) => {` | Got one! |
| [11-seven-searching.md](11-seven-searching.md) | `Damaged, { class: C_LASER_TURRET, faction: F_TRAINING_DRONES }` | Damage detected. Source not found. Searching. |
| [12-mortars.md](12-mortars.md) | `Timer, { ids: [5] }` | Mortar Trucks fire over ridges, but only at what somebody can see. Order two from the Vehicle Factory. |
| [13-seven-radar.md](13-seven-radar.md) | `Built, { class: C_RADAR_TOWER, faction: F_YOU }` | A radar has been detected. Hello. |
| [14-pathfinder-hint.md](14-pathfinder-hint.md) | `Timer, { ids: [1] }` | The Pathfinder is built at the Light Factory. |
| [15-beacons-hint.md](15-beacons-hint.md) | `Timer, { ids: [3] }` | Send a Pathfinder towards each bouncing marker. The minimap shows where you have not been. |
| [16-radar-hint.md](16-radar-hint.md) | `Timer, { ids: [4] }` | Select your Builder, choose Radar Tower, and place it near your other buildings. |
| [17-mortars-hint.md](17-mortars-hint.md) | `Timer, { ids: [6] }` | Mortar Trucks are built at the Vehicle Factory. |
| [18-spotter-hint.md](18-spotter-hint.md) | `Timer, { ids: [7] }` | Send a Pathfinder to the bouncing marker on the overlook. |
| [19-camp-hint.md](19-camp-hint.md) | `Timer, { ids: [8] }` | Select the Mortar Trucks and right-click a turret. Mortars silent? Keep a scout watching, and bring the trucks closer. |
| [20-pip-down.md](20-pip-down.md) | `Destroyed, { unit: U_PIP }` | Commander, your Scout is down. Recovery has the pilot, safe and well. |
| [21-hq-lost.md](21-hq-lost.md) | `Every, { ticks: 5 }` | Control to all units. Headquarters is lost. We're calling off the mission. |
