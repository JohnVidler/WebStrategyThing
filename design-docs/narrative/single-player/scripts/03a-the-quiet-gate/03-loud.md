# The Quiet Gate 3: loud

- **Trigger:** `Destroyed, { faction: F_CITADEL_SENTRIES }`
- **Only if:** `quiet === 1`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `loud` | Hint | Warden | You have made noise. The Citadel is awake now: the sentries will come. |  |  |

## Mission logic

```js
on(Destroyed, { faction: F_CITADEL_SENTRIES }, () => {
  if (quiet === 1) {
    quiet = 0;
    objective(O_QUIET, FAILED);
    hint(S_LOUD);
  }
});
```
