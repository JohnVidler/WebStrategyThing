# Eyes Open 17: mortars hint

- **Trigger:** `Timer, { ids: [6] }`
- **Only if:** `step === 4`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `mortars_hint` | Hint | (game) | Mortar Trucks are built at the Vehicle Factory. |  |  |

## Mission logic

```js
on(Timer, { ids: [6] }, () => {
  if (step === 4) {
    hint(S_MORTARS_HINT);
    after(600, 6);
  }
});
```
