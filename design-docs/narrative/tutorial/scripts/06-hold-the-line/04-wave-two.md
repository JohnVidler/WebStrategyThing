# Hold the Line 4: wave two

- **Trigger:** `Timer, { ids: [4] }`
- **Only if:** `step !== 7 && sent2 === 0 && sent1 === 1 && groupSize(1) === 0`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `wave_two` | Comms | Control | level | Control here. More contacts on the scope, Commander. This group's larger. |  |  |
| `seven_attendance` | Comms | Seven | machine | Attendance has improved. |  |  |

## Mission logic

```js
on(Timer, { ids: [4] }, () => {
  if (step !== 7 && sent2 === 0 && sent1 === 1 && groupSize(1) === 0) {
    sent2 = 1;
    step = 4;
    clearOverlay(ANY);
    const n = spawn(C_TRAINING_DRONE, F_TRAINING_DRONES, MK_DRONE_GATE, 7, 2);
    const o = orderGroup(2, ATTACK, MK_BEACON);
    sound(SND_ALARM);
    comms(S_WAVE_TWO, CRITICAL);
    comms(S_SEVEN_ATTENDANCE, BOTTOM);
  }
});
```
