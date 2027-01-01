# First Orders 11: targets hint

- **Trigger:** `Timer, { ids: [3] }`
- **Only if:** `step === 3`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `targets_hint` | Hint | (game) | Select your Scouts, then right-click one of the targets. |  |  |

## Mission logic

```js
on(Timer, { ids: [3] }, () => {
  if (step === 3) {
    hint(S_TARGETS_HINT);
    after(300, 3);
  }
});
```
