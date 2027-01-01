# First Orders 5: comms hint

- **Trigger:** `Every, { ticks: 5 }`
- **Only if:** `step === 1 && inRegion(U_PIP, R_PAD_ONE)`
- **Note:** Pip and nobody else, looked for where she is now: she may have gone to the pad before being asked.

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `comms_hint` | Hint | (game) |  | Missed something? Comms, at the bottom of the screen, keeps every message. |  |  |
| `pip_there` | Comms | Pip | bright | There! Did you time that? Tell me you timed that. |  |  |
| `squad` | Comms | Sergeant Marlow | dry | One Scout's a rumour. Four's a patrol. Bring them all to the next pad. | Drag a box round them, then right-click the pad |  |

## Mission logic

```js
on(Every, { ticks: 5 }, () => {
  if (step === 1 && inRegion(U_PIP, R_PAD_ONE)) {
    step = 2;
    clearOverlay(ANY);
    objective(O_MOVE, DONE);
    objective(O_SQUAD, SHOWN);
    highlight(R_PAD_TWO);
    point(UI_COMMS);
    hint(S_COMMS_HINT);
    comms(S_PIP_THERE, BOTTOM);
    comms(S_SQUAD, BOTTOM);
    after(300, 2);
  }
});
```
