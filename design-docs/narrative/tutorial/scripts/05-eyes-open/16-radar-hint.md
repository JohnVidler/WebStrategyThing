# Eyes Open 16: radar hint

- **Trigger:** `Timer, { ids: [4] }`
- **Only if:** `step === 3`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `radar_hint` | Hint | (game) | Select your Builder, choose Radar Tower, and place it near your other buildings. |  |  |

## Mission logic

```js
on(Timer, { ids: [4] }, () => {
  if (step === 3) {
    hint(S_RADAR_HINT);
    after(600, 4);
  }
});
```
