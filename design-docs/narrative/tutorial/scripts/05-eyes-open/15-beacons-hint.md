# Eyes Open 15: beacons hint

- **Trigger:** `Timer, { ids: [3] }`
- **Only if:** `step === 2`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `beacons_hint` | Hint | (game) | Send a Pathfinder towards each bouncing marker. The minimap shows where you have not been. |  |  |

## Mission logic

```js
on(Timer, { ids: [3] }, () => {
  if (step === 2) {
    hint(S_BEACONS_HINT);
    after(600, 3);
  }
});
```
