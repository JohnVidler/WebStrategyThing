# Hold the Line 6: beacon hit

- **Trigger:** `Damaged, { unit: U_RIDGE_BEACON }`
- **Only if:** `step !== 7 && hit === 0 && alive(U_RIDGE_BEACON)`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `beacon_hit` | Comms | Control | level | Commander, your beacon is under fire. |  |  |

## Mission logic

```js
on(Damaged, { unit: U_RIDGE_BEACON }, () => {
  if (step !== 7 && hit === 0 && alive(U_RIDGE_BEACON)) {
    hit = 1;
    comms(S_BEACON_HIT, CRITICAL);
  }
});
```
