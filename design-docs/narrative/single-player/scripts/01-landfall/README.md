# Landfall

## Executive summary

The player lands, meets Echo, and learns to harvest, build and defend the landing site.

- The enemy's computer player is held back for the first four minutes, then a small raid arrives.
- Finding the dead relay is optional, and leads to the bonus mission instead of The Long Ridge.
- No parts are limited: the starter units are enough to win.

Level file: `campaigns/storyline/maps/01-landfall.json`.

## Objectives in the mission

- `econ`: Field three harvesters
- `fragment`: Defeat the local fragment's forces
- `relay`: Optional: investigate the dead relay

## Dialog, in script order

| File | Trigger | Opens with |
| --- | --- | --- |
| [00-briefing.md](00-briefing.md) | Before the mission | Briefing |
| [01-echo-1.md](01-echo-1.md) | `Landed, { faction: F_YOU }` | You made it down. I am Echo, a relay that stayed awake. This is your drop site: the headquarters will rise right here. |
| [02-econ.md](02-econ.md) | `Held, { faction: F_YOU, what: UNITS, class: C_HARVESTER, atLeast: 3 }` | Three harvesters at work. That is an economy. |
| [03-signal.md](03-signal.md) | `Entered, { region: R_DEAD_RELAY, faction: F_YOU }` | You found my relay. It is still broadcasting, but only to a place I cannot reach from here. There is a bonus job in it, if you have the nerve after this fight. |
| [04-warning.md](04-warning.md) | `Timer, { ids: [1] }` | Scouts report the local fragment massing south east of the middle. Walls and turrets before engines. |
| [05-raid.md](05-raid.md) | `Timer, { ids: [2] }` | They are coming for your drop site. All of them at once. |
| [06-done-signal.md](06-done-signal.md) | `Destroyed, { faction: F_LOCAL_FRAGMENT }` | The local fragment has gone quiet. And you found the relay first: I will take you to what it is sending. |
