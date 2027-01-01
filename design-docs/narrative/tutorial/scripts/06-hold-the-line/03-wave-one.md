# Hold the Line 3: wave one

- **Trigger:** `Timer, { ids: [2] }`
- **Only if:** `step !== 7 && sent1 === 0`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `wave_one` | Comms | Control | level | Commander, this is Control. We're tracking contacts, and they're heading for the gap. |  |  |
| `protect` | Comms | Sergeant Marlow | brisk | Here they come. Keep that beacon standing, and have Grist hold the gap. | Click Grist, the Tank, then right-click the gap |  |

## Mission logic

```js
on(Timer, { ids: [2] }, () => {
  if (step !== 7 && sent1 === 0) {
    sent1 = 1;
    if (step === 1) {
      step = 2;
    }
    const n = spawn(C_TRAINING_DRONE, F_TRAINING_DRONES, MK_DRONE_GATE, 4, 1);
    const o = orderGroup(1, ATTACK, MK_BEACON);
    objective(O_PROTECT, SHOWN);
    point(UI_ALERTS);
    sound(SND_ALARM);
    comms(S_WAVE_ONE, CRITICAL);
    comms(S_PROTECT, BOTTOM);
  }
});
```
