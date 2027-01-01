# Landfall 4: warning

- **Trigger:** `Timer, { ids: [1] }`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `warning` | Hint | Echo | Scouts report the local fragment massing south east of the middle. Walls and turrets before engines. |  |  |

## Mission logic

```js
on(Timer, { ids: [1] }, () => {
  hint(S_WARNING);
  highlight(R_APPROACH);
  sound(SND_ALARM);
});
```
