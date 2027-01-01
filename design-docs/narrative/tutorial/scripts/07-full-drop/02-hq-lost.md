# The Full Drop 2: hq lost

- **Trigger:** `Every, { ticks: 10 }`
- **Only if:** `over === 0`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `hq_lost` | Comms | Control | level | Control to all units. Headquarters is lost. We're calling off the mission. |  | `landed === 1 && !alive(U_HQ)` |
| `lost` | Comms (waits) | Sergeant Marlow | warm | That one got away from you. Same pod, same ground. Go again. |  | `landed === 1 && !alive(U_HQ)` |
| `seven_closed` | Comms | Seven | machine | Range closed. You were an above-average inconvenience. |  | `landed === 1 && count(F_TRAINING_DRONES, ANY, ANY) === 0` |
| `grist_done` | Comms | Grist | weary | Seen worse. |  | `landed === 1 && count(F_TRAINING_DRONES, ANY, ANY) === 0` |
| `medal` | Comms | Sergeant Marlow | warm | From him, that's a medal. |  | `landed === 1 && count(F_TRAINING_DRONES, ANY, ANY) === 0` |
| `done` | Comms (waits) | Sergeant Marlow | warm | Go and find a real fight, Commander. |  | `landed === 1 && count(F_TRAINING_DRONES, ANY, ANY) === 0` |
| `centre` | Comms | Sergeant Marlow | dry | The middle is yours. Keep it that way. |  | `otherwise` and `saidCentre === 0 && count(F_YOU, C_RESOURCE_SILO, R_CENTRE) > 0` |
| `sunset` | Comms | Control | level | Commander, this is Control. The sun's setting at your position. Expect solar output to fall. |  | `otherwise` and `saidSunset === 0 && time() >= 840` |
| `grist_ready` | Comms | Grist | weary | Tank ready... My back isn't. |  | `otherwise` and `saidTank === 0 && count(F_YOU, C_TANK, ANY) > 0 && speaking() === 0` |

## Mission logic

```js
on(Every, { ticks: 10 }, () => {
  if (over === 0) {
    if (landed === 0 && alive(U_HQ)) {
      landed = 1;
    }
    if (landed === 1 && !alive(U_HQ)) {
      over = 1;
      clearOverlay(ANY);
      clearPoi(ANY);
      objective(O_HQ, FAILED);
      comms(S_HQ_LOST, CRITICAL);
      commsWait(S_LOST, CRITICAL);
      lose();
    } else if (landed === 1 && count(F_TRAINING_DRONES, ANY, ANY) === 0) {
      over = 1;
      clearOverlay(ANY);
      clearPoi(ANY);
      objective(O_DESTROY, DONE);
      objective(O_HQ, DONE);
      if (objectiveState(O_HARVESTERS) === SHOWN) {
        objective(O_HARVESTERS, HIDDEN);
      }
      if (objectiveState(O_SILO) === SHOWN) {
        objective(O_SILO, HIDDEN);
      }
      comms(S_SEVEN_CLOSED, CRITICAL);
      comms(S_GRIST_DONE, CRITICAL);
      comms(S_MEDAL, CRITICAL);
      commsWait(S_DONE, CRITICAL);
      win();
    } else {
      if (objectiveState(O_HARVESTERS) === SHOWN && count(F_YOU, C_HARVESTER, ANY) >= 6) {
        objective(O_HARVESTERS, DONE);
      }
      if (saidCentre === 0 && count(F_YOU, C_RESOURCE_SILO, R_CENTRE) > 0) {
        saidCentre = 1;
        objective(O_SILO, DONE);
        comms(S_CENTRE, BOTTOM);
      }
      if (saidSunset === 0 && time() >= 840) {
        saidSunset = 1;
        comms(S_SUNSET, BOTTOM);
      }
      if (saidTank === 0 && count(F_YOU, C_TANK, ANY) > 0 && speaking() === 0) {
        saidTank = 1;
        comms(S_GRIST_READY, BOTTOM);
      }
    }
  }
});
```
