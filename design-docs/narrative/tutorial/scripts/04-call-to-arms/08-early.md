# Call to Arms 8: early

- **Trigger:** `Every, { ticks: 5 }`
- **Only if:** `step < 9 && force === 0`
- **Note:** The factory, the muster and the assault, from the state of the world twice a second.

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `early` | Comms | Sergeant Marlow | dry | Early. Bold. Carry on, then, and destroy every turret and drone in there. |  | `scouts + heavy >= 3 \|\| broken === 1` and `step < 5` |

## Mission logic

```js
on(Every, { ticks: 5 }, () => {
  if (step < 9 && force === 0) {
    const scouts = count(F_YOU, C_SCOUT, R_DRONE_OUTPOST);
    const heavy = count(F_YOU, C_TANK, R_DRONE_OUTPOST);
    const turrets = count(F_TRAINING_DRONES, C_LASER_TURRET, ANY);
    const guards = count(F_TRAINING_DRONES, C_TRAINING_DRONE, R_DRONE_OUTPOST);
    broken = 0;
    if (turrets < 2 || guards < 4) {
      broken = 1;
    }
    if (scouts + heavy >= 3 || broken === 1) {
      const all = count(F_YOU, C_SCOUT, ANY);
      const allTanks = count(F_YOU, C_TANK, ANY);
      force = all + allTanks;
      if (force < 1) {
        force = 1;
      }
      if (step < 5) {
        step = 5;
        clearOverlay(ANY);
        objective(O_FACTORY, HIDDEN);
        objective(O_MUSTER, HIDDEN);
        objective(O_VEHICLE, HIDDEN);
        objective(O_TANKS, HIDDEN);
        if (sent !== 1) {
          objective(O_ATTACK, HIDDEN);
        }
        objective(O_OUTPOST, SHOWN);
        highlight(R_DRONE_OUTPOST);
        comms(S_EARLY, BOTTOM);
        after(600, 6);
      }
    }
  }
});
```
