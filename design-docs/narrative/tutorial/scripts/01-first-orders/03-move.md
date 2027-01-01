# First Orders 3: move

- **Trigger:** `PlayerChoice, { choice: 1 }`
- **Only if:** `step === 0`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `move` | Comms | Sergeant Marlow | warm | That's Pip. Pick her out and send her to the marked pad. | Click Pip, then right-click the pad |  |

## Mission logic

```js
on(PlayerChoice, { choice: 1 }, () => {
  if (step === 0) {
    step = 1;
    objective(O_MOVE, SHOWN);
    arrow(U_PIP);
    highlight(R_PAD_ONE);
    point(UI_OBJECTIVES);
    comms(S_MOVE, BOTTOM);
    after(300, 1);
  }
});
```
