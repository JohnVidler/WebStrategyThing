# First Orders 8: seven targets

- **Trigger:** `Destroyed, { faction: F_TRAINING_DRONES }`
- **Only if:** `step < 4 && count(F_TRAINING_DRONES, ANY, R_RANGE) === 0`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `seven_targets` | Comms | Seven | machine | Targets destroyed. The targets have been informed. |  |  |
| `sweep` | Comms | Sergeant Marlow | plain | Now the canyon. Pick up the whole squad from the Units list. | Hover over Units, then click Scout |  |
| `sweep_go` | Comms | Sergeant Marlow | brisk | Attack-move to the far end. They'll deal with anything on the way. | Attack: [key orderAttack], then click the ground |  |

## Mission logic

```js
on(Destroyed, { faction: F_TRAINING_DRONES }, () => {
  if (step < 4 && count(F_TRAINING_DRONES, ANY, R_RANGE) === 0) {
    step = 4;
    clearOverlay(ANY);
    objective(O_TARGETS, DONE);
    objective(O_SWEEP, SHOWN);
    poi(MK_CANYON_END);
    const id = point(UI_UNITS);
    ring = id;
    comms(S_SEVEN_TARGETS, BOTTOM);
    comms(S_SWEEP, BOTTOM);
    comms(S_SWEEP_GO, BOTTOM);
    after(450, 4);
  }
});
```
