# Landfall 5: raid

- **Trigger:** `Timer, { ids: [2] }`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `raid` | Comms | Echo | They are coming for your drop site. All of them at once. |  |  |

## Mission logic

```js
on(Timer, { ids: [2] }, () => {
  clearOverlay(ANY);
  aiOn(F_LOCAL_FRAGMENT);
  spawn(C_FRAGMENT_RAIDER, F_LOCAL_FRAGMENT, MK_RAID_GATE, 3);
  aiAttack(F_LOCAL_FRAGMENT, MK_DROP);
  comms(S_RAID, CRITICAL);
});
```
