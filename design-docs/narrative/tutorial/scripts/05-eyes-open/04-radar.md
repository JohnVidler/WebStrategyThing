# Eyes Open 4: radar

- **Trigger:** `Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });`
- **Only if:** `step === 2 && found >= 3 && speaking() === 0`
- **Note:** Scouting with anything else than a Pathfinder must work too: going near a beacon starts the hunt.

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `radar` | Comms | Sergeant Marlow | plain | Radar finds what you can't see. Have your Builder put up a Radar Tower near your base. | Select your Builder, open Defence, pick Radar Tower, then click the ground | `count(F_YOU, C_RADAR_TOWER, ANY) === 0` |
| `spotlight` | Comms | Sergeant Marlow | dry | That pass is very dark. If there's matter to spare, build a Spotlight Tower to light it up. | Optional. It is under Defence too | `count(F_YOU, C_RADAR_TOWER, ANY) === 0` |

## Mission logic

```js
on(Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });
  if (step === 2 && found >= 3 && speaking() === 0) {
    step = 3;
    objective(O_BEACONS, DONE);
    objective(O_RADAR, SHOWN);
    objective(O_SPOTLIGHT, SHOWN);
    if (count(F_YOU, C_RADAR_TOWER, ANY) === 0) {
      const r = point(UI_RADAR);
      ring = r;
      comms(S_RADAR, BOTTOM);
      comms(S_SPOTLIGHT, BOTTOM);
      after(600, 4);
      after(1200, 5);
    }
  }
});
```
