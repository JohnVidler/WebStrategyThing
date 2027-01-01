# Eyes Open 8: next gun

- **Trigger:** `Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });`
- **Only if:** `step === 6 && again === 0 && count(F_TRAINING_DRONES, C_LASER_TURRET, ANY) < 3`
- **Note:** Scouting with anything else than a Pathfinder must work too: going near a beacon starts the hunt.

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `next_gun` | Comms | Sergeant Marlow | hushed | That's one gun. Move your eyes up, then your trucks, and do it again until the camp's gone. | The trucks can only hit what a Pathfinder, a Scout or radar can see | `count(F_TRAINING_DRONES, C_LASER_TURRET, ANY) > 0` |

## Mission logic

```js
on(Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });
  if (step === 6 && again === 0 && count(F_TRAINING_DRONES, C_LASER_TURRET, ANY) < 3) {
    again = 1;
    if (count(F_TRAINING_DRONES, C_LASER_TURRET, ANY) > 0) {
      comms(S_NEXT_GUN, BOTTOM);
    }
  }
});
```
