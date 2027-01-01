# The Quiet Gate

## Executive summary

The other ending, for players who heard the Warden's terms: slip a unit past patrols and into the Citadel's court within ten minutes.

- It teaches speed and sensing. Designs are limited to light hulls without weapons or armour, and to six in all.
- Leaving every sentry unharmed is optional, and changes the closing line.
- Being seen does not count against the player, because missions cannot detect it yet.

Level file: `campaigns/storyline/maps/03a-the-quiet-gate.json`.

## Objectives in the mission

- `court`: Move a unit of yours into the Citadel court
- `quiet`: Optional: do not destroy a single sentry

## Dialog, in script order

| File | Trigger | Opens with |
| --- | --- | --- |
| [00-briefing.md](00-briefing.md) | Before the mission | Briefing |
| [01-briefing.md](01-briefing.md) | `Landed, { faction: F_YOU }` | Quietly, Commander. Two patrols and a gun in the courtyard. Be fast, be light. |
| [02-patrol.md](02-patrol.md) | `Entered, { region: R_OUTER_GAP, faction: F_YOU }` | That is the first patrol. Wait for it to swing away from the gap. |
| [03-loud.md](03-loud.md) | `Destroyed, { faction: F_CITADEL_SENTRIES }` | You have made noise. The Citadel is awake now: the sentries will come. |
| [04-court-quiet.md](04-court-quiet.md) | `Entered, { region: R_COURT, faction: F_YOU }` | Not one sentry destroyed. Nobody will know you were here until it is too late. |
| [05-court.md](05-court.md) | `Entered, { region: R_COURT, faction: F_YOU }` | You are in. You have done what I could not. The Citadel is yours. |
| [06-time.md](06-time.md) | `Timer, { ids: [1] }` | Two minutes left before the guard changes. |
