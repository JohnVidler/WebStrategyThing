# Eyes Open 20: pip down

- **Trigger:** `Destroyed, { unit: U_PIP }`
- **Only if:** `step < 9`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `pip_down` | Comms | Control | level | Commander, your Scout is down. Recovery has the pilot, safe and well. |  |  |

## Mission logic

```js
on(Destroyed, { unit: U_PIP }, () => {
  if (step < 9) {
    comms(S_PIP_DOWN, BOTTOM);
  }
});
```
