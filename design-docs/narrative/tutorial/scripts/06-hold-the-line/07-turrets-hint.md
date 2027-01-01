# Hold the Line 7: turrets hint

- **Trigger:** `Timer, { ids: [1] }`
- **Only if:** `step === 1`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `turrets_hint` | Hint | (game) | Turrets need power. Build them near a pylon, inside the outline. |  |  |

## Mission logic

```js
on(Timer, { ids: [1] }, () => {
  if (step === 1) {
    hint(S_TURRETS_HINT);
    after(450, 1);
  }
});
```
