# Hold the Line 5: wave three

- **Trigger:** `Timer, { ids: [6] }`
- **Only if:** `step !== 7 && sent3 === 0 && sent2 === 1 && groupSize(2) === 0`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `wave_three` | Comms | Control | urgent | Commander, explosion at the east wall! They've opened a second way in. |  |  |
| `interesting` | Comms | Sergeant Marlow | dry | Now it's interesting. Watch both gaps, and keep everything you've got close to the beacon. |  |  |

## Mission logic

```js
on(Timer, { ids: [6] }, () => {
  if (step !== 7 && sent3 === 0 && sent2 === 1 && groupSize(2) === 0) {
    sent3 = 1;
    step = 6;
    clearOverlay(ANY);
    const t = terrain(MK_EAST_WALL, 2, 0);
    effect(FX_EXPLOSION, MK_EAST_WALL);
    sound(SND_RUMBLE);
    highlight(R_EAST_GAP);
    const n = spawn(C_TRAINING_DRONE, F_TRAINING_DRONES, MK_DRONE_GATE, 4, 3);
    const m = spawn(C_ROCKET_TRUCK, F_TRAINING_DRONES, MK_DRONE_GATE, 2, 4);
    const o = orderGroup(3, ATTACK, MK_BEACON);
    const p = orderGroup(4, ATTACK, MK_BEACON);
    comms(S_WAVE_THREE, CRITICAL);
    comms(S_INTERESTING, BOTTOM);
  }
});
```
