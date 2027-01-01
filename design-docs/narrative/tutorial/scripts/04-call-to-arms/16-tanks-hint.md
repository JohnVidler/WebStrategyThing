# Call to Arms 16: tanks hint

- **Trigger:** `Timer, { ids: [6] }`
- **Only if:** `step === 5`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `tanks_hint` | Hint | (game) | Build a Vehicle Factory near your other buildings, then queue two Tanks in it. |  | `count(F_YOU, C_TANK, ANY) === 0 && count(F_YOU, C_SCOUT, ANY) < 6` |
| `assault_hint` | Hint | (game) | Select Tanks and Scouts, press [key orderAttack], then click inside the outlined outpost. |  | `otherwise` |

## Mission logic

```js
on(Timer, { ids: [6] }, () => {
  if (step === 5) {
    // After an early start the Tank lesson was dropped, so say how to get one.
    if (count(F_YOU, C_TANK, ANY) === 0 && count(F_YOU, C_SCOUT, ANY) < 6) {
      hint(S_TANKS_HINT);
    } else {
      hint(S_ASSAULT_HINT);
    }
    after(600, 6);
  }
});
```
