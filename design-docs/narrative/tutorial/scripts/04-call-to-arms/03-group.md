# Call to Arms 3: group

- **Trigger:** `Every, { ticks: 5 }`
- **Only if:** `step === 2 && count(F_YOU, C_SCOUT, R_MUSTER) >= 6`
- **Note:** The factory, the muster and the assault, from the state of the world twice a second.

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `group` | Comms | Sergeant Marlow | plain | Now make them a group. Select all six and give them a number, to call them from anywhere. | Select them, hold [key groupAssign] and press 1. Press 1 to pick them again |  |

## Mission logic

```js
on(Every, { ticks: 5 }, () => {
  if (step === 2 && count(F_YOU, C_SCOUT, R_MUSTER) >= 6) {
    step = 3;
    clearOverlay(ANY);
    objective(O_MUSTER, DONE);
    const g = point(UI_GROUPS);
    groups = g;
    comms(S_GROUP, BOTTOM);
    if (sent === 0) {
      after(150, 2);
    }
    if (sent === 2) {
      after(30, 4);
    }
  }
});
```
