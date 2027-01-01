# Call to Arms 11: tanks

- **Trigger:** `Timer, { ids: [4] }`
- **Only if:** `step === 3 && sent === 2`
- **Note:** The muster was beaten to it: the skirmish was over before the step it ends.

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `tanks` | Comms | Sergeant Marlow | plain | Next, Tanks. They outrange turrets. Have Tully build a Vehicle Factory, then order two Tanks from it. | Select Tully, open Production, then pick Vehicle Factory |  |

## Mission logic

```js
on(Timer, { ids: [4] }, () => {
  if (step === 3 && sent === 2) {
    step = 4;
    clearOverlay(ANY);
    objective(O_VEHICLE, SHOWN);
    objective(O_TANKS, SHOWN);
    comms(S_TANKS, BOTTOM);
    after(600, 5);
  }
});
```
