# The Long Ridge

## Executive summary

The player breaks through three lanes held by the rival fragment, then chooses whether to hear the Warden's terms.

- It teaches armour and the cannon. Parts are limited, with at most two armour plates a design, and a ready-made armoured unit is supplied.
- **The campaign's main choice is here**: hearing the terms ends the mission and leads to The Quiet Gate; fighting on leads to The Citadel.
- **Known fault**: the Warden's own speech (`parley`) is never shown, so the player hears of the offer only from Echo.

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
