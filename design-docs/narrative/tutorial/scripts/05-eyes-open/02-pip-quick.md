# Eyes Open 2: pip quick

- **Trigger:** `Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });`
- **Only if:** `step < 9 && scout === 0 && count(F_YOU, C_PATHFINDER, ANY) > 0`
- **Note:** Scouting with anything else than a Pathfinder must work too: going near a beacon starts the hunt.

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `pip_quick` | Comms | Pip | bright | Ooh, it's quick. Not as quick as me. Is it? |  | `step < 3 && alive(U_PIP)` |

## Mission logic

```js
on(Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });
  if (step < 9 && scout === 0 && count(F_YOU, C_PATHFINDER, ANY) > 0) {
    scout = 1;
    objective(O_PATHFINDER, DONE);
    want = 1;
    if (step < 3 && alive(U_PIP)) {
      comms(S_PIP_QUICK, BOTTOM);
    }
  }
});
```
