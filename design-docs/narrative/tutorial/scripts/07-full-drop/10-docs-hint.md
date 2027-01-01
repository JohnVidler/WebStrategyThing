# The Full Drop 10: docs hint

- **Trigger:** `Timer, { ids: [5] }`
- **Only if:** `over === 0`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `docs_hint` | Hint | (game) | Docs opens the Manual at any time. |  |  |

## Mission logic

```js
on(Timer, { ids: [5] }, () => {
  if (over === 0) {
    const ring = point(UI_DOCS);
    docsRing = ring;
    hint(S_DOCS_HINT);
    after(150, 7);
  }
});
```
