# The Long Ridge 3: raid

- **Trigger:** `Timer, { ids: [2] }`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `raid` | Comms | Echo | The first raiders are through the gap and coming for your drop site. |  |  |

## Mission logic

```js
on(Timer, { ids: [2] }, () => {
  clearOverlay(ANY);
  aiOn(F_RIVAL_FRAGMENT);
  spawn(C_RIDGE_RAIDER, F_RIVAL_FRAGMENT, MK_RIVAL_GATE, 3);
  aiAttack(F_RIVAL_FRAGMENT, MK_DROP);
  comms(S_RAID, CRITICAL);
});
```
