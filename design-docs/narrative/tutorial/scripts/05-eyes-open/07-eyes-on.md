# Eyes Open 7: eyes on

- **Trigger:** `Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });`
- **Only if:** `step === 5 && count(F_YOU, C_PATHFINDER, R_RIDGE) > 0`
- **Note:** Scouting with anything else than a Pathfinder must work too: going near a beacon starts the hunt.

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `eyes_on` | Comms | Sergeant Marlow | hushed | Eyes on. Now select your Mortar Trucks, and send them at the turret on the pass. | Select the Mortar Trucks, then right-click the turret |  |

## Mission logic

```js
on(Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });
  if (step === 5 && count(F_YOU, C_PATHFINDER, R_RIDGE) > 0) {
    step = 6;
    clearOverlay(ANY);
    clearPoi(overlook);
    objective(O_SPOTTER, DONE);
    objective(O_CAMP, SHOWN);
    highlight(R_CAMP);
    poi(MK_CAMP);
    comms(S_EYES_ON, BOTTOM);
    after(600, 8);
  }
});
```
