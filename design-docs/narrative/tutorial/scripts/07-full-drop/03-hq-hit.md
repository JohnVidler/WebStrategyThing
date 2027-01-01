# The Full Drop 3: hq hit

- **Trigger:** `Damaged, { unit: U_HQ }`
- **Only if:** `over === 0 && saidHit === 0 && alive(U_HQ)`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `hq_hit` | Comms | Control | urgent | Commander, your headquarters is under attack! |  |  |

## Mission logic

```js
on(Damaged, { unit: U_HQ }, () => {
  if (over === 0 && saidHit === 0 && alive(U_HQ)) {
    saidHit = 1;
    comms(S_HQ_HIT, CRITICAL);
  }
});
```
