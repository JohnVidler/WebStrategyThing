# The Citadel 3: raid

- **Trigger:** `Timer, { ids: [2] }`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `raid` | Comms | Echo | The fragment is sending everything it has: the raiders are heading for your drop site. |  |  |

## Mission logic

```js
on(Timer, { ids: [2] }, () => {
  clearOverlay(ANY);
  aiOn(F_THE_FRAGMENT);
  spawn(C_FRAGMENT_RAIDER, F_THE_FRAGMENT, MK_RAID_GATE, 4);
  aiAttack(F_THE_FRAGMENT, MK_DROP);
  comms(S_RAID, CRITICAL);
});
```
