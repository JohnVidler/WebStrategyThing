# The Full Drop 8: no army

- **Trigger:** `Timer, { ids: [3] }`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `no_army` | Comms | Sergeant Marlow | dry | Quiet won't last. Order some Scouts or Tanks, and keep them near your HQ. | Click a factory, open Build Units, then click a unit | `over === 0 && count(F_YOU, C_SCOUT, ANY) + count(F_YOU, C_HAWK, ANY) + count(F_YOU, C_TANK, ANY) + count(F_YOU, C_LANCER, ANY) + count(F_YOU, C_MORTAR_TRUCK, ANY) + count(F_YOU, C_ROCKET_TRUCK, ANY) < 4` |

## Mission logic

```js
on(Timer, { ids: [3] }, () => {
  // One condition: a mission script cannot keep a sum in a const.
  if (over === 0 && count(F_YOU, C_SCOUT, ANY) + count(F_YOU, C_HAWK, ANY) + count(F_YOU, C_TANK, ANY) + count(F_YOU, C_LANCER, ANY) + count(F_YOU, C_MORTAR_TRUCK, ANY) + count(F_YOU, C_ROCKET_TRUCK, ANY) < 4) {
    comms(S_NO_ARMY, BOTTOM);
  }
});
```
