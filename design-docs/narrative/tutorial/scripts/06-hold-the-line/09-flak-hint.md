# Hold the Line 9: flak hint

- **Trigger:** `Timer, { ids: [5] }`
- **Only if:** `step === 5 && objectiveState(O_FLAK) === SHOWN`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `flak_hint` | Hint | (game) | Select Tully, choose Flak Turret and place it inside the outline. |  |  |

## Mission logic

```js
on(Timer, { ids: [5] }, () => {
  if (step === 5 && objectiveState(O_FLAK) === SHOWN) {
    hint(S_FLAK_HINT);
    after(450, 5);
  }
});
```
