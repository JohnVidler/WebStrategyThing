# Eyes Open 12: mortars

- **Trigger:** `Timer, { ids: [5] }`
- **Only if:** `step === 3`
- **Note:** Radar never built: on to the mortars anyway, so the mission cannot stall.

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `mortars` | Comms | Sergeant Marlow | plain | Mortar Trucks fire over ridges, but only at what somebody can see. Order two from the Vehicle Factory. | Click the Vehicle Factory, open Build Units, then click Mortar Truck twice |  |

## Mission logic

```js
on(Timer, { ids: [5] }, () => {
  if (step === 3) {
    step = 4;
    clearOverlay(ANY);
    objective(O_MORTARS, SHOWN);
    comms(S_MORTARS, BOTTOM);
    after(600, 6);
  }
});
```
