# Eyes Open 9: seven found

- **Trigger:** `Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });`
- **Only if:** `step < 9 && standing === 0`
- **Note:** Scouting with anything else than a Pathfinder must work too: going near a beacon starts the hunt.

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `seven_found` | Comms | Seven | machine | Search complete. The source was you. |  |  |
| `pip_done` | Comms | Pip | bright | Did you see that? I saw that! I saw all of it! |  | `alive(U_PIP)` |
| `done` | Comms (waits) | Sergeant Marlow | warm | They never saw you. That's how it's supposed to go. |  |  |

## Mission logic

```js
on(Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });
  if (step < 9 && standing === 0) {
    step = 9;
    clearOverlay(ANY);
    clearPoi(ANY);
    objective(O_CAMP, DONE);
    comms(S_SEVEN_FOUND, CRITICAL);
    if (alive(U_PIP)) {
      comms(S_PIP_DONE, CRITICAL);
    }
    commsWait(S_DONE, CRITICAL);
    win();
  }
});
```
