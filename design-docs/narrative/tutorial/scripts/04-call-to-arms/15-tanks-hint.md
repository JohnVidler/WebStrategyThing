# Call to Arms 15: tanks hint

- **Trigger:** `Timer, { ids: [5] }`
- **Only if:** `step === 4`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `tanks_hint` | Hint | (game) | Build a Vehicle Factory near your other buildings, then queue two Tanks in it. |  |  |

## Mission logic

```js
on(Timer, { ids: [5] }, () => {
  if (step === 4) {
    hint(S_TANKS_HINT);
    after(600, 5);
  }
});
```
