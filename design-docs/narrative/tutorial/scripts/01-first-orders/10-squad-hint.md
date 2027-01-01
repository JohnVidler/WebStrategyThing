# First Orders 10: squad hint

- **Trigger:** `Timer, { ids: [2] }`
- **Only if:** `step === 2`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `squad_hint` | Hint | (game) | Hold the left button and drag a box round all four Scouts. |  |  |

## Mission logic

```js
on(Timer, { ids: [2] }, () => {
  if (step === 2) {
    hint(S_SQUAD_HINT);
    after(300, 2);
  }
});
```
