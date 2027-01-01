# Power Up 3: stranded

- **Trigger:** `Timer, { ids: [1] }`
- **Only if:** `rescue === 1`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `stranded` | Comms | Sergeant Marlow | concerned | A Scout's gone flat. Select a charged unit, and send it to the flat one to share some energy. | Click a charged unit, then right-click the flat Scout |  |

## Mission logic

```js
on(Timer, { ids: [1] }, () => {
  if (rescue === 1) {
    rescue = 2;
    setEnergy(U_STRANDED, 0);
    objective(O_RESCUE, SHOWN);
    const id = arrow(U_STRANDED);
    mark = id;
    comms(S_STRANDED, CRITICAL);
  }
});
```
