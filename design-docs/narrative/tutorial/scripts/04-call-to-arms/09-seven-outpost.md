# Call to Arms 9: seven outpost

- **Trigger:** `Every, { ticks: 5 }`
- **Only if:** `step < 9 && standing === 0`
- **Note:** The factory, the muster and the assault, from the state of the world twice a second.

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `seven_outpost` | Comms | Seven | machine | Outpost lost. It has been removed from the inventory. |  |  |
| `grist_done` | Comms | Grist | weary | Told you. Turrets. |  | `leftTanks > 0` |
| `done_well` | Comms (waits) | Sergeant Marlow | warm | You brought most of them home. That's the part I look at. |  | `(left + leftTanks) * 2 >= force` |
| `done_hard` | Comms (waits) | Sergeant Marlow | plain | You won. Now count who came back, and we'll work on that. |  | `otherwise` |

## Mission logic

```js
on(Every, { ticks: 5 }, () => {
  if (step < 9 && standing === 0) {
    step = 9;
    clearOverlay(ANY);
    clearPoi(ANY);
    if (sent === 1) {
      objective(O_ATTACK, HIDDEN);
    }
    objective(O_OUTPOST, DONE);
    const left = count(F_YOU, C_SCOUT, ANY);
    const leftTanks = count(F_YOU, C_TANK, ANY);
    comms(S_SEVEN_OUTPOST, CRITICAL);
    if (leftTanks > 0) {
      comms(S_GRIST_DONE, CRITICAL);
    }
    if ((left + leftTanks) * 2 >= force) {
      commsWait(S_DONE_WELL, CRITICAL);
    } else {
      commsWait(S_DONE_HARD, CRITICAL);
    }
    win();
  }
});
```
