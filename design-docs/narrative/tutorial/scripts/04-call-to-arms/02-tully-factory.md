# Call to Arms 2: tully factory

- **Trigger:** `Every, { ticks: 5 }`
- **Only if:** `step === 1 && count(F_YOU, C_LIGHT_FACTORY, ANY) > 0`
- **Note:** The factory, the muster and the assault, from the state of the world twice a second.

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `tully_factory` | Comms | Tully | warm | There. Still smells of paint. |  | `alive(U_TULLY)` |
| `rally` | Comms | Sergeant Marlow | dry | Tell the factory where to send its Scouts. Select it, then set its rally point on the outlined ground. | Select the factory, then right-click the outlined ground |  |
| `muster` | Comms | Sergeant Marlow | brisk | Now order six Scouts from it, and they'll gather there by themselves. | Click Scout six times, or hold [key fillQueue] and click once to fill the queue |  |

## Mission logic

```js
on(Every, { ticks: 5 }, () => {
  if (step === 1 && count(F_YOU, C_LIGHT_FACTORY, ANY) > 0) {
    step = 2;
    objective(O_FACTORY, DONE);
    objective(O_MUSTER, SHOWN);
    highlight(R_MUSTER);
    if (alive(U_TULLY)) {
      comms(S_TULLY_FACTORY, BOTTOM);
    }
    comms(S_RALLY, BOTTOM);
    comms(S_MUSTER, BOTTOM);
    after(600, 3);
  }
});
```
