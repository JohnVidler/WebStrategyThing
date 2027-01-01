# Groundwork 2: grow done

- **Trigger:** `Every, { ticks: 5 }`
- **Only if:** `step < 7`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `grow_done` | Comms | Sergeant Marlow | dry | Three. Now we're getting somewhere. |  | `grown === 0 && count(F_YOU, C_HARVESTER, ANY) >= 3` |
| `tully_there` | Comms | Tully | gentle | Good ground. Barely needs flattening. |  | `seen === 0 && step >= 3 && (inRegion(U_TULLY, R_EAST_FIELD) \|\| (!alive(U_TULLY) && count(F_YOU, C_BUILDER, R_EAST_FIELD) > 0))` and `inRegion(U_TULLY, R_EAST_FIELD) && count(F_YOU, C_RESOURCE_SILO, R_EAST_FIELD) === 0` |
| `tully_silo` | Comms | Tully | gentle | Straight, level and full of room. Lovely. |  | `built === 0 && count(F_YOU, C_RESOURCE_SILO, R_EAST_FIELD) > 0` and `alive(U_TULLY)` |
| `reassign_done` | Comms | Sergeant Marlow | dry | That's the whole trick. Close fields, close silos. |  | `sent === 0 && count(F_YOU, C_HARVESTER, R_EAST_FIELD) > 0` |
| `first_load` | Comms | Sergeant Marlow | dry | Fill, unload, repeat. It knows its job, so let it work. |  | `step === 1 && loaded === 1 && intro === 1 && speaking() === 0` |
| `grow` | Comms | Sergeant Marlow | dry | One Harvester isn't enough. Your HQ builds them, so select it and queue two more. | Click the HQ, open Build Units, then click Harvester twice | `move === 1` and `grown === 0` |
| `builder` | Comms | Sergeant Marlow | plain | Now, meet Tully... your Builder. Every building you'll ever own gets put up by a Builder. |  | `move === 1` and `seen === 0 && built === 0` and `alive(U_TULLY)` |
| `look` | Comms | Sergeant Marlow | plain | There's a richer field to the east. We only build where we can see, so send Tully. | Click Tully, then right-click the field | `move === 1` and `seen === 0 && built === 0` |
| `tully_go` | Comms | Tully | gentle | On my way. I'll bring a level. |  | `move === 1` and `seen === 0 && built === 0` and `alive(U_TULLY)` |
| `silo` | Comms | Sergeant Marlow | plain | A silo stores what your Harvesters bring in. Have Tully put one beside that field. | Select Tully, pick Resource Silo in the left pane, then click the ground: green fits, red does not | `move === 1` and `built === 0` |
| `reassign` | Comms | Sergeant Marlow | plain | Shorter trip, more matter. Send a Harvester to the rich field. | Click a Harvester, then right-click the field | `move === 1` and `sent === 0` |
| `bank` | Comms | Sergeant Marlow | plain | Now watch the total climb. If it turns red, you're spending faster than you earn. |  | `move === 1` and `banked === 0` |
| `tully_done` | Comms | Tully | gentle | Listen to that. Silo's filling. |  | `move === 1` and `otherwise` and `alive(U_TULLY)` |
| `done` | Comms (waits) | Sergeant Marlow | warm | That's an economy. Everything else you build stands on it. |  | `move === 1` and `otherwise` |
| `grow_hint` | Hint | (game) |  | Click the HQ. Harvester is under Build Units in the left pane. |  | `step >= 2 && step <= 5` and `step === 2 && idle >= 400` |
| `look_hint` | Hint | (game) |  | Tully is the Builder near your HQ. |  | `step >= 2 && step <= 5` and `step === 3 && idle >= 400` |
| `silo_hint` | Hint | (game) |  | Select Tully, choose Resource Silo, and click a green spot inside the outline. |  | `step >= 2 && step <= 5` and `step === 4 && idle >= 450` |
| `reassign_hint` | Hint | (game) |  | Right-click the field itself, not the ground beside it. |  | `step >= 2 && step <= 5` and `step === 5 && idle >= 200` |
| `top_up` | Comms | Sergeant Marlow | dry | You're short. Take this, and don't tell the quartermaster. |  | `step < 7 && built === 0 && pool(F_YOU) < 420` and `low >= 600` |

## Mission logic

```js
on(Every, { ticks: 5 }, () => {
  if (step < 7) {
    move = 0;
    if (grown === 0 && count(F_YOU, C_HARVESTER, ANY) >= 3) {
      grown = 1;
      objective(O_GROW, DONE);
      comms(S_GROW_DONE, BOTTOM);
    }
    // Tully has to make the trip; another Builder only counts once Tully is gone.
    if (seen === 0 && step >= 3 && (inRegion(U_TULLY, R_EAST_FIELD) || (!alive(U_TULLY) && count(F_YOU, C_BUILDER, R_EAST_FIELD) > 0))) {
      seen = 1;
      objective(O_LOOK, DONE);
      if (inRegion(U_TULLY, R_EAST_FIELD) && count(F_YOU, C_RESOURCE_SILO, R_EAST_FIELD) === 0) {
        comms(S_TULLY_THERE, BOTTOM);
      }
    }
    if (built === 0 && count(F_YOU, C_RESOURCE_SILO, R_EAST_FIELD) > 0) {
      built = 1;
      seen = 1;
      objective(O_LOOK, DONE);
      objective(O_SILO, DONE);
      if (alive(U_TULLY)) {
        comms(S_TULLY_SILO, BOTTOM);
      }
    }
    if (sent === 0 && count(F_YOU, C_HARVESTER, R_EAST_FIELD) > 0) {
      sent = 1;
      objective(O_REASSIGN, DONE);
      comms(S_REASSIGN_DONE, BOTTOM);
    }

    if (step === 1 && (grown === 1 || built === 1 || sent === 1)) {
      move = 1;
    }
    if (step === 1 && loaded === 1 && intro === 1 && speaking() === 0) {
      comms(S_FIRST_LOAD, BOTTOM);
      move = 1;
    }
    if ((step === 2 && grown === 1) || (step === 3 && seen === 1) || (step === 4 && built === 1) || (step === 5 && sent === 1) || (step === 6 && banked === 1)) {
      move = 1;
    }

    if (move === 1) {
      clearOverlay(ANY);
      clearPoi(ANY);
      ring = 0;
      idle = 0;
      if (step === 6) {
        objective(O_BANK, DONE);
      }
      if (grown === 0) {
        step = 2;
        objective(O_GROW, SHOWN);
        arrow(U_HQ);
        point(UI_BUILD);
        comms(S_GROW, BOTTOM);
      } else if (seen === 0 && built === 0) {
        step = 3;
        objective(O_LOOK, SHOWN);
        poi(MK_EAST_FIELD);
        highlight(R_EAST_FIELD);
        if (alive(U_TULLY)) {
          arrow(U_TULLY);
          comms(S_BUILDER, BOTTOM);
        }
        comms(S_LOOK, BOTTOM);
        if (alive(U_TULLY)) {
          comms(S_TULLY_GO, BOTTOM);
        }
      } else if (built === 0) {
        step = 4;
        objective(O_SILO, SHOWN);
        highlight(R_EAST_FIELD);
        point(UI_BUILD);
        comms(S_SILO, BOTTOM);
      } else if (sent === 0) {
        step = 5;
        objective(O_REASSIGN, SHOWN);
        highlight(R_EAST_FIELD);
        point(UI_SELECTION);
        comms(S_REASSIGN, BOTTOM);
      } else if (banked === 0) {
        step = 6;
        objective(O_BANK, SHOWN);
        point(UI_MATTER);
        comms(S_BANK, BOTTOM);
      } else {
        step = 7;
        objective(O_BANK, DONE);
        if (alive(U_TULLY)) {
          comms(S_TULLY_DONE, CRITICAL);
        }
        commsWait(S_DONE, CRITICAL);
        win();
      }
    }

    if (step >= 2 && step <= 5) {
      idle = idle + 5;
      if (step === 2 && idle >= 400) {
        hint(S_GROW_HINT);
        idle = 0;
      }
      if (step === 3 && idle >= 400) {
        hint(S_LOOK_HINT);
        idle = 0;
      }
      if (step === 4 && idle >= 450) {
        hint(S_SILO_HINT);
        idle = 0;
      }
      if (step === 5 && idle >= 200) {
        hint(S_REASSIGN_HINT);
        idle = 0;
      }
    }

    // Wasted matter must not stall the silo: top the pool up after a minute too poor for one.
    if (step < 7 && built === 0 && pool(F_YOU) < 420) {
      low = low + 5;
      if (low >= 600) {
        low = 0;
        give(F_YOU, 200);
        comms(S_TOP_UP, BOTTOM);
      }
    } else {
      low = 0;
    }
  }
});
```
