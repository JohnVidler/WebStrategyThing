# Eyes Open 18: spotter hint

- **Trigger:** `Timer, { ids: [7] }`
- **Only if:** `step === 5`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `spotter_hint` | Hint | (game) | Send a Pathfinder to the bouncing marker on the overlook. |  |  |

## Mission logic

```js
on(Timer, { ids: [7] }, () => {
  if (step === 5) {
    hint(S_SPOTTER_HINT);
    after(600, 7);
  }
});
```
