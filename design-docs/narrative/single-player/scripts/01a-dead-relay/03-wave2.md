# The Dead Relay 3: wave2

- **Trigger:** `Timer, { ids: [2] }`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `wave2` | Comms | Echo | Bigger this time. Pull your turrets in around the pylon. |  |  |

## Mission logic

```js
on(Timer, { ids: [2] }, () => {
  spawn(C_STATIC_DRONE, F_STATIC_SWARM, MK_SWARM_GATE, 4);
  aiAttack(F_STATIC_SWARM, MK_RELAY);
  comms(S_WAVE2, CRITICAL);
});
```
