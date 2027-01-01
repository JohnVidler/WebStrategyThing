# Groundwork 1: welcome

- **Trigger:** `Start`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `welcome` | Comms (waits) | Sergeant Marlow | plain | Everything out here is built from matter, and matter comes out of the ground. |  |  |
| `harvester` | Comms (waits) | Sergeant Marlow | plain | This is a Harvester. It digs matter out of those fields and carries it home to your silo. |  | `step === 1` |
| `matter_tile` | Comms (waits) | Sergeant Marlow | plain | Your matter is at the top. Hover over it to see where it's kept. |  | `step === 1` |

## Mission logic

```js
on(Start, () => {
  immune(F_YOU, ON);
  commsWait(S_WELCOME, BOTTOM);
  // Each thing is pointed at as it is introduced; a player who is already ahead cuts this short.
  if (step === 1) {
    arrow(U_HARVESTER_ONE);
    commsWait(S_HARVESTER, BOTTOM);
  }
  if (step === 1) {
    const id = point(UI_MATTER);
    ring = id;
    commsWait(S_MATTER_TILE, BOTTOM);
  }
  intro = 1;
});
```
