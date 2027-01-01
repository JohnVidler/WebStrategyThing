# Call to Arms 5: grist turrets

- **Trigger:** `Every, { ticks: 5 }`
- **Only if:** `step > 1 && step < 9 && tanks === 0 && count(F_YOU, C_TANK, ANY) >= 1`
- **Note:** The factory, the muster and the assault, from the state of the world twice a second.

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `grist_turrets` | Comms | Grist | weary | They've got turrets. Course they do. |  | `step < 5` |
| `shells_hint` | Hint | (game) |  | Tanks fire shells made of matter. They refill at a silo by themselves. |  | `step < 5` |

## Mission logic

```js
on(Every, { ticks: 5 }, () => {
  if (step > 1 && step < 9 && tanks === 0 && count(F_YOU, C_TANK, ANY) >= 1) {
    tanks = 1;
    if (step < 5) {
      comms(S_GRIST_TURRETS, BOTTOM);
      hint(S_SHELLS_HINT);
    }
  }
});
```
