# The Dead Relay

## Executive summary

A bonus mission: keep the relay's pylon standing for four minutes in the dark, against three growing waves.

- It teaches holding a point, turrets, and seeing at night.
- Losing the pylon loses the mission.
- The reward is story only, because levels cannot pass anything on to later ones.

Level file: `campaigns/storyline/maps/01a-dead-relay.json`.

## Objectives in the mission

- `hold`: Keep the relay pylon standing for four minutes

## Dialog, in script order

| File | Trigger | Opens with |
| --- | --- | --- |
| [00-briefing.md](00-briefing.md) | Before the mission | Briefing |
| [01-briefing.md](01-briefing.md) | `Landed, { faction: F_YOU }` | Four minutes of power, Commander. Keep the relay pylon standing and I will do the rest. |
| [02-wave1.md](02-wave1.md) | `Timer, { ids: [1] }` | First wave, south east, and it is dark. Lights are on your side of the hill. |
| [03-wave2.md](03-wave2.md) | `Timer, { ids: [2] }` | Bigger this time. Pull your turrets in around the pylon. |
| [04-wave3.md](04-wave3.md) | `Timer, { ids: [3] }` | The last wave. Hold on. |
| [05-one-minute.md](05-one-minute.md) | `Timer, { ids: [4] }` | One minute of upload left. |
| [06-done.md](06-done.md) | `Every, { ticks: 50 }` | Upload complete. I know where the fragment keeps its signal now: the long ridge, east of here. |
