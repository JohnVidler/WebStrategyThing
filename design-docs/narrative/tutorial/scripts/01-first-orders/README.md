# First Orders

## Executive summary

Look around, pick units, and give orders. The player has four Scouts, one of them Pip, and no base, matter or power to think about.

- It cannot be lost: the Scouts take no damage and the targets are unarmed.
- The script keeps the Scouts charged, because energy is taught in mission 3.

Level file: `campaigns/training/maps/01-first-orders.json`, built from `scripts/tutorial/m1.mjs`.

## Objectives in the mission

- `move`: Send Pip to the marked pad
- `squad`: Bring all four Scouts to the next pad
- `targets`: Destroy the targets on the range
- `sweep`: Clear the canyon

## Dialog, in script order

| File | Trigger | Opens with |
| --- | --- | --- |
| [00-briefing.md](00-briefing.md) | Before the mission | Briefing |
| [01-welcome.md](01-welcome.md) | `Start` | Marlow here. You have four Scouts, and nothing out here can hurt them. |
| [02-camera-more.md](02-camera-more.md) | `PlayerChoice, { choice: 2 }` | Slide the view to the edges and back. The range isn't going anywhere. |
| [03-move.md](03-move.md) | `PlayerChoice, { choice: 1 }` | That's Pip. Pick her out and send her to the marked pad. |
| [04-pip-ready.md](04-pip-ready.md) | `Interface, { action: ACT_SELECT, unit: U_PIP }` | Me? Me! Where are we going? |
| [05-comms-hint.md](05-comms-hint.md) | `Every, { ticks: 5 }` | Missed something? Comms, at the bottom of the screen, keeps every message. |
| [06-squad-done.md](06-squad-done.md) | `Entered, { region: R_PAD_TWO, faction: F_YOU }` | Good. Nobody got lost. |
| [07-pip-done.md](07-pip-done.md) | `Destroyed, { faction: F_TRAINING_DRONES }` | All clear! Again? Can we go again? |
| [08-seven-targets.md](08-seven-targets.md) | `Destroyed, { faction: F_TRAINING_DRONES }` | Targets destroyed. The targets have been informed. |
| [09-move-hint.md](09-move-hint.md) | `Timer, { ids: [1] }` | Click Pip, then right-click inside the outlined pad. |
| [10-squad-hint.md](10-squad-hint.md) | `Timer, { ids: [2] }` | Hold the left button and drag a box round all four Scouts. |
| [11-targets-hint.md](11-targets-hint.md) | `Timer, { ids: [3] }` | Select your Scouts, then right-click one of the targets. |
| [12-sweep-hint.md](12-sweep-hint.md) | `Timer, { ids: [4] }` | Choose Attack in the left pane, then click the far end of the canyon. |
