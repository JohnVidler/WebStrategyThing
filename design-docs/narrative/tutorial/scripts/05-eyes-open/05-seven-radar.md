# Eyes Open 5: seven radar

- **Trigger:** `Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });`
- **Only if:** `step === 3 && count(F_YOU, C_RADAR_TOWER, ANY) > 0`
- **Note:** Scouting with anything else than a Pathfinder must work too: going near a beacon starts the hunt.

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `seven_radar` | Comms | Seven | machine | A radar has been detected. Hello. |  |  |
| `mortars` | Comms | Sergeant Marlow | plain | Mortar Trucks fire over ridges, but only at what somebody can see. Order two from the Vehicle Factory. | Click the Vehicle Factory, open Build Units, then click Mortar Truck twice |  |

## Mission logic

```js
on(Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });
  if (step === 3 && count(F_YOU, C_RADAR_TOWER, ANY) > 0) {
    step = 4;
    clearOverlay(ANY);
    objective(O_RADAR, DONE);
    objective(O_MORTARS, SHOWN);
    comms(S_SEVEN_RADAR, BOTTOM);
    comms(S_MORTARS, BOTTOM);
    after(600, 6);
  }
});
```
