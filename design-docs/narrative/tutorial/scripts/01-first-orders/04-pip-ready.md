# First Orders 4: pip ready

- **Trigger:** `Interface, { action: ACT_SELECT, unit: U_PIP }`
- **Only if:** `step === 1 && greeted === 0 && speaking() === 0`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `pip_ready` | Comms | Pip | bright | Me? Me! Where are we going? |  |  |

## Mission logic

```js
on(Interface, { action: ACT_SELECT, unit: U_PIP }, () => {
  if (step === 1 && greeted === 0 && speaking() === 0) {
    greeted = 1;
    point(UI_SELECTION);
    comms(S_PIP_READY, BOTTOM);
  }
});
```
