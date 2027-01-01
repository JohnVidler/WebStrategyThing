# Landfall 3: signal

- **Trigger:** `Entered, { region: R_DEAD_RELAY, faction: F_YOU }`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `signal` | Comms | Echo | You found my relay. It is still broadcasting, but only to a place I cannot reach from here. There is a bonus job in it, if you have the nerve after this fight. |  |  |

## Mission logic

```js
on(Entered, { region: R_DEAD_RELAY, faction: F_YOU }, () => {
  signalled = 1;
  objective(O_RELAY, DONE);
  next(L_01A_DEAD_RELAY);
  comms(S_SIGNAL, CRITICAL);
  effect(FX_SPARKS, MK_RELAY, 3);
  sound(SND_PING);
});
```
