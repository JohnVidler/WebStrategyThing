# Call to Arms 13: muster hint

- **Trigger:** `Timer, { ids: [3] }`
- **Only if:** `step === 2`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `muster_hint` | Hint | (game) | Scouts waiting at the factory? Select them and right-click the outlined ground. |  |  |

## Mission logic

```js
on(Timer, { ids: [3] }, () => {
  if (step === 2) {
    hint(S_MUSTER_HINT);
    after(600, 3);
  }
});
```
