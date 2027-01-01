# The Quiet Gate 5: court

- **Trigger:** `Entered, { region: R_COURT, faction: F_YOU }`
- **Only if:** `quiet === 0`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `court` | Comms | Warden | You are in. You have done what I could not. The Citadel is yours. |  |  |

## Mission logic

```js
on(Entered, { region: R_COURT, faction: F_YOU }, () => {
  if (quiet === 0) {
    comms(S_COURT, BOTTOM);
  }
});
```
