# First Orders 12: sweep hint

- **Trigger:** `Timer, { ids: [4] }`
- **Only if:** `step === 4`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `sweep_hint` | Hint | (game) | Choose Attack in the left pane, then click the far end of the canyon. |  |  |

## Mission logic

```js
on(Timer, { ids: [4] }, () => {
  if (step === 4) {
    hint(S_SWEEP_HINT);
    after(450, 4);
  }
});
```
