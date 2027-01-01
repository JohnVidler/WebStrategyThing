# Call to Arms 17: hq lost

- **Trigger:** `Every, { ticks: 5 }`
- **Only if:** `step < 9 && alive(U_HQ) === 0`
- **Note:** By a look rather than the Destroyed event: a headquarters its owner demolishes raises no death.

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `hq_lost` | Comms | Control | level | Control to all units. Headquarters is lost. We're calling off the mission. |  |  |
| `lost` | Comms (waits) | Sergeant Marlow | warm | It happens. It happened to me. Go again. |  |  |

## Mission logic

```js
on(Every, { ticks: 5 }, () => {
  if (step < 9 && alive(U_HQ) === 0) {
    step = 9;
    clearOverlay(ANY);
    clearPoi(ANY);
    comms(S_HQ_LOST, CRITICAL);
    commsWait(S_LOST, CRITICAL);
    lose();
  }
});
```
