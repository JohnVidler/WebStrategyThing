# The Dead Relay 2: wave1

- **Trigger:** `Timer, { ids: [1] }`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `wave1` | Comms | Echo | First wave, south east, and it is dark. Lights are on your side of the hill. |  |  |

## Mission logic

```js
on(Timer, { ids: [1] }, () => {
  clearOverlay(ANY);
  aiOn(F_STATIC_SWARM);
  spawn(C_STATIC_DRONE, F_STATIC_SWARM, MK_SWARM_GATE, 3);
  aiAttack(F_STATIC_SWARM, MK_RELAY);
  comms(S_WAVE1, CRITICAL);
  sound(SND_ALARM);
});
```
