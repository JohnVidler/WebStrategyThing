# The Full Drop 6: more harvesters

- **Trigger:** `Timer, { ids: [1] }`
- **Only if:** `over === 0 && count(F_YOU, C_HARVESTER, ANY) < 4`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `more_harvesters` | Comms | Sergeant Marlow | plain | Matter first. Order a couple more Harvesters from your HQ, and they'll pay for themselves. | Click your headquarters, open Build Units, then click Harvester |  |

## Mission logic

```js
on(Timer, { ids: [1] }, () => {
  if (over === 0 && count(F_YOU, C_HARVESTER, ANY) < 4) {
    comms(S_MORE_HARVESTERS, BOTTOM);
  }
});
```
