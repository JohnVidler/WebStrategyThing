# First Orders 9: move hint

- **Trigger:** `Timer, { ids: [1] }`
- **Only if:** `step === 1`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `move_hint` | Hint | (game) | Click Pip, then right-click inside the outlined pad. |  |  |

## Mission logic

```js
on(Timer, { ids: [1] }, () => {
  if (step === 1) {
    hint(S_MOVE_HINT);
    after(300, 1);
  }
});
```
