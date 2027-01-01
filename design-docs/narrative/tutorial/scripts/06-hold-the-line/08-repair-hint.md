# Hold the Line 8: repair hint

- **Trigger:** `Timer, { ids: [3] }`
- **Only if:** `step === 3 && objectiveState(O_REPAIR) === SHOWN`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `repair_hint` | Hint | (game) | Click your headquarters, open Build Units and choose Repair Drone. |  |  |

## Mission logic

```js
on(Timer, { ids: [3] }, () => {
  if (step === 3 && objectiveState(O_REPAIR) === SHOWN) {
    hint(S_REPAIR_HINT);
    after(450, 3);
  }
});
```
