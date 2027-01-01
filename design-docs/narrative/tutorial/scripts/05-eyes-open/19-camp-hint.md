# Eyes Open 19: camp hint

- **Trigger:** `Timer, { ids: [8] }`
- **Only if:** `step === 6`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `camp_hint` | Hint | (game) | Select the Mortar Trucks and right-click a turret. Mortars silent? Keep a scout watching, and bring the trucks closer. |  |  |

## Mission logic

```js
on(Timer, { ids: [8] }, () => {
  if (step === 6) {
    hint(S_CAMP_HINT);
    after(600, 8);
  }
});
```
