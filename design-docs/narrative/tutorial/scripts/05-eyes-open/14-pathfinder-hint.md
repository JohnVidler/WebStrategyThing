# Eyes Open 14: pathfinder hint

- **Trigger:** `Timer, { ids: [1] }`
- **Only if:** `step < 3 && scout === 0`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `pathfinder_hint` | Hint | (game) | The Pathfinder is built at the Light Factory. |  |  |

## Mission logic

```js
on(Timer, { ids: [1] }, () => {
  if (step < 3 && scout === 0) {
    hint(S_PATHFINDER_HINT);
    after(450, 1);
  }
});
```
