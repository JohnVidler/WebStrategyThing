# Call to Arms 4: seven early

- **Trigger:** `Every, { ticks: 5 }`
- **Only if:** `sent === 1 && step < 9 && groupSize(1) === 0`
- **Note:** The factory, the muster and the assault, from the state of the world twice a second.

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `seven_early` | Comms | Seven | machine | The scheduled attack has concluded early. |  | `step === 3` |
| `tanks` | Comms | Sergeant Marlow | plain | Next, Tanks. They outrange turrets. Have Tully build a Vehicle Factory, then order two Tanks from it. | Select Tully, open Production, then pick Vehicle Factory | `step === 3` |
| `seven_early` | Comms | Seven | machine | The scheduled attack has concluded early. |  | `otherwise` and `step < 3` |

## Mission logic

```js
on(Every, { ticks: 5 }, () => {
  if (sent === 1 && step < 9 && groupSize(1) === 0) {
    sent = 2;
    clearPoi(ANY);
    // Drones that only ran down were not stopped by anybody, so that earns no tick.
    if (hit === 1) {
      objective(O_ATTACK, DONE);
    } else {
      objective(O_ATTACK, HIDDEN);
    }
    if (step === 3) {
      step = 4;
      clearOverlay(ANY);
      objective(O_VEHICLE, SHOWN);
      objective(O_TANKS, SHOWN);
      comms(S_SEVEN_EARLY, BOTTOM);
      comms(S_TANKS, BOTTOM);
      after(600, 5);
    } else {
      if (step < 3) {
        comms(S_SEVEN_EARLY, BOTTOM);
      }
      if (step === 5) {
        poi(MK_DRONE_OUTPOST);
      }
    }
  }
});
```
