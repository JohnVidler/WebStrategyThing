# The Quiet Gate 4: court quiet

- **Trigger:** `Entered, { region: R_COURT, faction: F_YOU }`
- **Only if:** `quiet === 1`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `court_quiet` | Comms | Warden | Not one sentry destroyed. Nobody will know you were here until it is too late. |  |  |

## Mission logic

```js
on(Entered, { region: R_COURT, faction: F_YOU }, () => {
  if (quiet === 1) {
    objective(O_QUIET, DONE);
    comms(S_COURT_QUIET, BOTTOM);
  }
});
```
