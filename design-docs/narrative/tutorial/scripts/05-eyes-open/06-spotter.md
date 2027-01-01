# Eyes Open 6: spotter

- **Trigger:** `Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });`
- **Only if:** `step === 4 && count(F_YOU, C_MORTAR_TRUCK, ANY) >= 2`
- **Note:** Scouting with anything else than a Pathfinder must work too: going near a beacon starts the hunt.

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `spotter` | Comms | Sergeant Marlow | hushed | Now they need eyes. Send a Pathfinder to the overlook, and keep it there to watch the pass. | Click a Pathfinder, then right-click the outlined ground |  |

## Mission logic

```js
on(Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });
  if (step === 4 && count(F_YOU, C_MORTAR_TRUCK, ANY) >= 2) {
    step = 5;
    clearOverlay(ANY);
    objective(O_MORTARS, DONE);
    objective(O_SPOTTER, SHOWN);
    highlight(R_RIDGE);
    const spot = poi(MK_RIDGE);
    overlook = spot;
    comms(S_SPOTTER, BOTTOM);
    after(600, 7);
  }
});
```
