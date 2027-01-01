# The Dead Relay 4: wave3

- **Trigger:** `Timer, { ids: [3] }`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `wave3` | Comms | Echo | The last wave. Hold on. |  |  |

## Mission logic

```js
on(Timer, { ids: [3] }, () => {
  spawn(C_STATIC_DRONE, F_STATIC_SWARM, MK_SWARM_GATE, 5);
  aiAttack(F_STATIC_SWARM, MK_RELAY);
  comms(S_WAVE3, CRITICAL);
});
```
