# Hold the Line 2: beacon lost

- **Trigger:** `Every, { ticks: 10 }`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `beacon_lost` | Comms | Control | level | Control to all units. The beacon is gone. We're calling off the mission. |  | `step !== 7 && !alive(U_RIDGE_BEACON)` and `alive(U_TULLY)` |
| `tully_lost` | Comms (waits) | Tully | gentle | I'll build another one. |  | `step !== 7 && !alive(U_RIDGE_BEACON)` and `alive(U_TULLY)` |
| `beacon_lost` | Comms (waits) | Control | level | Control to all units. The beacon is gone. We're calling off the mission. |  | `step !== 7 && !alive(U_RIDGE_BEACON)` and `otherwise` |
| `hq_lost` | Comms | Control | level | Control to all units. Headquarters is lost. We're calling off the mission. |  | `step !== 7 && !alive(U_HQ)` |
| `lost` | Comms (waits) | Sergeant Marlow | plain | You watched the gap and lost the house. Next time, watch both. |  | `step !== 7 && !alive(U_HQ)` |
| `seven_noted` | Comms | Seven | machine | The beacon remains. This is noted with disappointment. |  | `step !== 7 && sent3 === 1 && groupSize(3) === 0 && groupSize(4) === 0` |
| `tully_done` | Comms | Tully | gentle | Not a scratch on it. Well... only a few scratches. |  | `step !== 7 && sent3 === 1 && groupSize(3) === 0 && groupSize(4) === 0` and `alive(U_TULLY)` |
| `done` | Comms (waits) | Sergeant Marlow | warm | Nobody remembers the ones who hold. I do. |  | `step !== 7 && sent3 === 1 && groupSize(3) === 0 && groupSize(4) === 0` |
| `tully_turrets` | Comms | Tully | gentle | Linked, level and humming. An unlinked turret is a statue. |  | `step !== 7 && objectiveState(O_TURRETS) === SHOWN && count(F_YOU, C_LASER_TURRET, R_MID_GAP) >= 2` and `alive(U_TULLY)` |
| `grist_polite` | Comms | Grist | weary | That was them being polite. |  | `step !== 7 && sent1 === 1 && objectiveState(O_REPAIR) === HIDDEN && groupSize(1) === 0` and `alive(U_GRIST)` |
| `tully_drone` | Comms | Tully | gentle | Oh, I like this one. |  | `step !== 7 && sent1 === 1 && objectiveState(O_REPAIR) === HIDDEN && groupSize(1) === 0` and `count(F_YOU, C_REPAIR_DRONE, ANY) > 0` and `alive(U_TULLY)` |
| `tully_dent` | Comms | Tully | gentle | They've dented it. I only finished that this morning. |  | `step !== 7 && sent1 === 1 && objectiveState(O_REPAIR) === HIDDEN && groupSize(1) === 0` and `otherwise` and `dented === 1 && alive(U_TULLY)` |
| `repair` | Comms | Sergeant Marlow | plain | Let's patch things up. A Repair Drone mends what's damaged by itself. Order one from the HQ. | Click your headquarters, open Build Units, then click Repair Drone | `step !== 7 && sent1 === 1 && objectiveState(O_REPAIR) === HIDDEN && groupSize(1) === 0` and `otherwise` |
| `seven_declined` | Comms | Seven | machine | Attendance has declined. |  | `step !== 7 && sent2 === 1 && objectiveState(O_FLAK) === HIDDEN && groupSize(2) === 0` |
| `grist_rockets` | Comms | Grist | weary | Rocket Trucks next. They'll sit back and shell us. |  | `step !== 7 && sent2 === 1 && objectiveState(O_FLAK) === HIDDEN && groupSize(2) === 0` and `alive(U_GRIST)` |
| `rockets` | Comms | Control | level | Be advised, Commander. We've sighted Rocket Trucks, and they have long range. |  | `step !== 7 && sent2 === 1 && objectiveState(O_FLAK) === HIDDEN && groupSize(2) === 0` and `otherwise` |
| `grist_flak` | Comms | Grist | weary | That'll do it. |  | `step !== 7 && sent2 === 1 && objectiveState(O_FLAK) === HIDDEN && groupSize(2) === 0` and `count(F_YOU, C_FLAK_TURRET, R_MID_GAP) > 0` and `alive(U_GRIST)` |
| `flak` | Comms | Sergeant Marlow | brisk | Then we shoot the rockets down. Have Tully build a Flak Turret near the gap. | Click Tully, your Builder. Open Defence, choose Flak Turret, then click inside the outline | `step !== 7 && sent2 === 1 && objectiveState(O_FLAK) === HIDDEN && groupSize(2) === 0` and `otherwise` |
| `tully_drone` | Comms | Tully | gentle | Oh, I like this one. |  | `step !== 7 && objectiveState(O_REPAIR) === SHOWN && count(F_YOU, C_REPAIR_DRONE, ANY) > 0` and `alive(U_TULLY)` |
| `grist_flak` | Comms | Grist | weary | That'll do it. |  | `step !== 7 && objectiveState(O_FLAK) === SHOWN && count(F_YOU, C_FLAK_TURRET, R_MID_GAP) > 0` and `alive(U_GRIST)` |

## Mission logic

```js
on(Every, { ticks: 10 }, () => {
  // The two losses are looked for here rather than with Destroyed, which a demolished building does not raise.
  if (step !== 7 && !alive(U_RIDGE_BEACON)) {
    step = 7;
    clearOverlay(ANY);
    objective(O_PROTECT, FAILED);
    if (alive(U_TULLY)) {
      comms(S_BEACON_LOST, CRITICAL);
      commsWait(S_TULLY_LOST, CRITICAL);
    } else {
      commsWait(S_BEACON_LOST, CRITICAL);
    }
    lose();
  } else if (step !== 7 && !alive(U_HQ)) {
    step = 7;
    clearOverlay(ANY);
    objective(O_PROTECT, FAILED);
    comms(S_HQ_LOST, CRITICAL);
    commsWait(S_LOST, CRITICAL);
    lose();
  } else if (step !== 7 && sent3 === 1 && groupSize(3) === 0 && groupSize(4) === 0) {
    step = 7;
    clearOverlay(ANY);
    objective(O_PROTECT, DONE);
    if (objectiveState(O_TURRETS) === SHOWN) {
      objective(O_TURRETS, HIDDEN);
    }
    if (objectiveState(O_REPAIR) === SHOWN) {
      objective(O_REPAIR, HIDDEN);
    }
    if (objectiveState(O_FLAK) === SHOWN) {
      objective(O_FLAK, HIDDEN);
    }
    comms(S_SEVEN_NOTED, CRITICAL);
    if (alive(U_TULLY)) {
      comms(S_TULLY_DONE, CRITICAL);
    }
    commsWait(S_DONE, CRITICAL);
    win();
  } else if (step !== 7 && objectiveState(O_TURRETS) === SHOWN && count(F_YOU, C_LASER_TURRET, R_MID_GAP) >= 2) {
    // Also counts if the first wave has already come: the objective is never taken away.
    if (step === 1) {
      step = 2;
      clearOverlay(ANY);
    }
    objective(O_TURRETS, DONE);
    if (alive(U_TULLY)) {
      comms(S_TULLY_TURRETS, BOTTOM);
    }
    if (sent1 === 0) {
      after(200, 2);
    }
  } else if (step !== 7 && sent1 === 1 && objectiveState(O_REPAIR) === HIDDEN && groupSize(1) === 0) {
    step = 3;
    clearOverlay(ANY);
    objective(O_REPAIR, SHOWN);
    if (alive(U_GRIST)) {
      comms(S_GRIST_POLITE, BOTTOM);
    }
    if (count(F_YOU, C_REPAIR_DRONE, ANY) > 0) {
      objective(O_REPAIR, DONE);
      if (alive(U_TULLY)) {
        comms(S_TULLY_DRONE, BOTTOM);
      }
      after(200, 4);
    } else {
      if (dented === 1 && alive(U_TULLY)) {
        comms(S_TULLY_DENT, BOTTOM);
        point(UI_MODULES);
      }
      comms(S_REPAIR, BOTTOM);
      after(450, 3);
      after(1200, 4);
    }
  } else if (step !== 7 && sent2 === 1 && objectiveState(O_FLAK) === HIDDEN && groupSize(2) === 0) {
    step = 5;
    clearOverlay(ANY);
    objective(O_FLAK, SHOWN);
    highlight(R_MID_GAP);
    comms(S_SEVEN_DECLINED, BOTTOM);
    if (alive(U_GRIST)) {
      comms(S_GRIST_ROCKETS, BOTTOM);
    } else {
      comms(S_ROCKETS, BOTTOM);
    }
    if (count(F_YOU, C_FLAK_TURRET, R_MID_GAP) > 0) {
      objective(O_FLAK, DONE);
      clearOverlay(ANY);
      if (alive(U_GRIST)) {
        comms(S_GRIST_FLAK, BOTTOM);
      }
      after(300, 6);
    } else {
      comms(S_FLAK, BOTTOM);
      after(450, 5);
      after(1800, 6);
    }
  } else if (step !== 7 && objectiveState(O_REPAIR) === SHOWN && count(F_YOU, C_REPAIR_DRONE, ANY) > 0) {
    if (step === 3) {
      clearOverlay(ANY);
    }
    objective(O_REPAIR, DONE);
    if (alive(U_TULLY)) {
      comms(S_TULLY_DRONE, BOTTOM);
    }
    if (sent2 === 0) {
      after(200, 4);
    }
  } else if (step !== 7 && objectiveState(O_FLAK) === SHOWN && count(F_YOU, C_FLAK_TURRET, R_MID_GAP) > 0) {
    clearOverlay(ANY);
    objective(O_FLAK, DONE);
    if (alive(U_GRIST)) {
      comms(S_GRIST_FLAK, BOTTOM);
    }
    if (sent3 === 0) {
      after(300, 6);
    }
  }
});
```
