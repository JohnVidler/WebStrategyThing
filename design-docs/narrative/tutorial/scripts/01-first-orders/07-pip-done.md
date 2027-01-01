# First Orders 7: pip done

- **Trigger:** `Destroyed, { faction: F_TRAINING_DRONES }`
- **Only if:** `step < 5 && count(F_TRAINING_DRONES, ANY, ANY) === 0`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `pip_done` | Comms | Pip | bright | All clear! Again? Can we go again? |  |  |
| `done` | Comms (waits) | Sergeant Marlow | warm | Good spacing. That'll do. |  |  |

## Mission logic

```js
on(Destroyed, { faction: F_TRAINING_DRONES }, () => {
  if (step < 5 && count(F_TRAINING_DRONES, ANY, ANY) === 0) {
    step = 5;
    clearOverlay(ANY);
    clearPoi(ANY);
    objective(O_TARGETS, DONE);
    objective(O_SWEEP, DONE);
    comms(S_PIP_DONE, CRITICAL);
    commsWait(S_DONE, CRITICAL);
    win();
  }
});
```
