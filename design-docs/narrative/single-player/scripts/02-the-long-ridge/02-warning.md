# The Long Ridge 2: warning

- **Trigger:** `Timer, { ids: [1] }`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `warning` | Hint | Echo | Armoured raiders are gathering at the rival gate. Plates are cheap: use them. |  |  |

## Mission logic

```js
on(Timer, { ids: [1] }, () => {
  hint(S_WARNING);
  highlight(R_NORTH_LANE);
  highlight(R_CENTRE_GAP);
  highlight(R_SOUTH_LANE);
});
```
