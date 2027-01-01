# The Quiet Gate 2: patrol

- **Trigger:** `Entered, { region: R_OUTER_GAP, faction: F_YOU }`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `patrol` | Hint | Warden | That is the first patrol. Wait for it to swing away from the gap. |  |  |

## Mission logic

```js
on(Entered, { region: R_OUTER_GAP, faction: F_YOU }, () => {
  hint(S_PATROL);
  arrow(U_PATROL_A);
});
```
