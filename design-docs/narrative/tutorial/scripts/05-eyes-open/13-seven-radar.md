# Eyes Open 13: seven radar

- **Trigger:** `Built, { class: C_RADAR_TOWER, faction: F_YOU }`
- **Only if:** `step >= 4 && step < 9 && objectiveState(O_RADAR) === SHOWN`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `seven_radar` | Comms | Seven | machine | A radar has been detected. Hello. |  |  |

## Mission logic

```js
on(Built, { class: C_RADAR_TOWER, faction: F_YOU }, () => {
  if (step >= 4 && step < 9 && objectiveState(O_RADAR) === SHOWN) {
    objective(O_RADAR, DONE);
    comms(S_SEVEN_RADAR, BOTTOM);
  }
});
```
