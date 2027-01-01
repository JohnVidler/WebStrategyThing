# The Long Ridge

Level file: `campaigns/storyline/maps/02-the-long-ridge.json`.

## Objectives in the mission

- `lanes`: Break through the ridge lanes
- `rival`: Settle the rival fragment: destroy it, or hear its terms

## Dialog, in script order

| File | Trigger | Opens with |
| --- | --- | --- |
| [00-briefing.md](00-briefing.md) | Before the mission | Briefing |
| [01-briefing.md](01-briefing.md) | `Landed, { faction: F_YOU }` | Two ridges, three lanes, one rival. They have armoured raiders; plates and cannons are open to you here. |
| [02-warning.md](02-warning.md) | `Timer, { ids: [1] }` | Armoured raiders are gathering at the rival gate. Plates are cheap: use them. |
| [03-raid.md](03-raid.md) | `Timer, { ids: [2] }` | The first raiders are through the gap and coming for your drop site. |
| [04-through.md](04-through.md) | `Entered, { region: R_EAST_SIDE, faction: F_YOU }` | You are through the ridges. Be careful: the rival is listening. |
| [05-terms.md](05-terms.md) | `PlayerChoice, { choice: 1 }` | Wise. My raiders are standing down. Follow the quiet gate and you will not meet a single sentry. |
| [06-defiant.md](06-defiant.md) | `PlayerChoice, { choice: 2 }` | Then come and take it. Every raider I have will meet you at my gate. |
| [07-done.md](07-done.md) | `Destroyed, { faction: F_RIVAL_FRAGMENT }` | The rival fragment is silent. The Citadel is next, and its four gates are all that is left. |
