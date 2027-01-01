# Call to Arms 7: assault

- **Trigger:** `Every, { ticks: 5 }`
- **Only if:** `step === 4 && count(F_YOU, C_TANK, ANY) >= 2`
- **Note:** The factory, the muster and the assault, from the state of the world twice a second.

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `assault` | Comms | Sergeant Marlow | brisk | Time to finish this. Charge up, select your Tanks and Scouts, and attack-move into the outpost. | Hover over Units, click Tank, then hold [key addSelect] and click Scout. Attack: [key orderAttack] |  |
| `assault_eyes` | Comms | Sergeant Marlow | dry | Tanks shoot further than they see. Keep the Scouts in front. |  |  |

## Mission logic

```js
on(Every, { ticks: 5 }, () => {
  if (step === 4 && count(F_YOU, C_TANK, ANY) >= 2) {
    step = 5;
    clearOverlay(ANY);
    // The HQ can build Tanks too (slowly): a factory never built is not ticked off.
    if (count(F_YOU, C_VEHICLE_FACTORY, ANY) === 0) {
      objective(O_VEHICLE, HIDDEN);
    }
    objective(O_TANKS, DONE);
    objective(O_OUTPOST, SHOWN);
    highlight(R_DRONE_OUTPOST);
    poi(MK_DRONE_OUTPOST);
    const u = point(UI_UNITS);
    ring = u;
    comms(S_ASSAULT, BOTTOM);
    comms(S_ASSAULT_EYES, BOTTOM);
    after(600, 6);
  }
});
```
