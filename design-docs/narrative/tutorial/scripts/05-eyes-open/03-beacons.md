# Eyes Open 3: beacons

- **Trigger:** `Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });`
- **Only if:** `step === 1 && want === 1`
- **Note:** Scouting with anything else than a Pathfinder must work too: going near a beacon starts the hunt.

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `beacons` | Comms | Sergeant Marlow | plain | Now find those three beacons. Send a scout to each marker, and stay clear of the patrols. | Select a Pathfinder or Pip, then right-click near a bouncing marker |  |

## Mission logic

```js
on(Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });
  if (step === 1 && want === 1) {
    step = 2;
    if (map > 0) {
      clearOverlay(map);
      clearOverlay(sight);
      map = 0;
    }
    objective(O_BEACONS, SHOWN);
    const a = poi(MK_BEACON_ONE);
    one = a;
    const b = poi(MK_BEACON_TWO);
    two = b;
    const c = poi(MK_BEACON_THREE);
    three = c;
    comms(S_BEACONS, BOTTOM);
    after(600, 3);
  }
});
```
