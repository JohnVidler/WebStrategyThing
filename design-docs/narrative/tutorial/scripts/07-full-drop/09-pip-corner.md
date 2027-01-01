# The Full Drop 9: pip corner

- **Trigger:** `Timer, { ids: [4] }`
- **Only if:** `over === 0 && corner > 0 && poiShown(corner)`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `pip_corner` | Comms | Pip | bright | Has anybody looked in the far corner? I could look in the far corner. |  |  |

## Mission logic

```js
on(Timer, { ids: [4] }, () => {
  if (over === 0 && corner > 0 && poiShown(corner)) {
    comms(S_PIP_CORNER, BOTTOM);
  }
});
```
