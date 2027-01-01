# Call to Arms 12: factory hint

- **Trigger:** `Timer, { ids: [1] }`
- **Only if:** `step === 1`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `factory_hint` | Hint | (game) | Select a Builder, choose Light Factory, and place it near your other buildings so it has power. |  |  |

## Mission logic

```js
on(Timer, { ids: [1] }, () => {
  if (step === 1) {
    hint(S_FACTORY_HINT);
    after(450, 1);
  }
});
```
