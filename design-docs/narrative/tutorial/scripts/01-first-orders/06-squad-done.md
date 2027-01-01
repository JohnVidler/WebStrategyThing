# First Orders 6: squad done

- **Trigger:** `Entered, { region: R_PAD_TWO, faction: F_YOU }`
- **Only if:** `step === 2 && count(F_YOU, C_SCOUT, R_PAD_TWO) >= 4`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `squad_done` | Comms | Sergeant Marlow | dry | Good. Nobody got lost. |  |  |
| `targets` | Comms | Sergeant Marlow | brisk | Targets to the north. Pick one, and your Scouts will do the rest. | Right-click a target |  |

## Mission logic

```js
on(Entered, { region: R_PAD_TWO, faction: F_YOU }, () => {
  if (step === 2 && count(F_YOU, C_SCOUT, R_PAD_TWO) >= 4) {
    step = 3;
    clearOverlay(ANY);
    objective(O_SQUAD, DONE);
    objective(O_TARGETS, SHOWN);
    poi(MK_RANGE);
    comms(S_SQUAD_DONE, BOTTOM);
    comms(S_TARGETS, BOTTOM);
    after(300, 3);
  }
});
```
