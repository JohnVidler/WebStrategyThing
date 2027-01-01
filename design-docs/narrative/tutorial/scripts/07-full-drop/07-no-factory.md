# The Full Drop 7: no factory

- **Trigger:** `Timer, { ids: [2] }`
- **Only if:** `over === 0 && count(F_YOU, C_LIGHT_FACTORY, ANY) + count(F_YOU, C_VEHICLE_FACTORY, ANY) + count(F_YOU, C_HEAVY_FACTORY, ANY) === 0`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `no_factory` | Comms | Sergeant Marlow | plain | You'll want a factory before they come looking. Have your Builder put up a Light Factory. | Click your Builder, open Production, pick Light Factory, then click the ground |  |

## Mission logic

```js
on(Timer, { ids: [2] }, () => {
  if (over === 0 && count(F_YOU, C_LIGHT_FACTORY, ANY) + count(F_YOU, C_VEHICLE_FACTORY, ANY) + count(F_YOU, C_HEAVY_FACTORY, ANY) === 0) {
    comms(S_NO_FACTORY, BOTTOM);
  }
});
```
