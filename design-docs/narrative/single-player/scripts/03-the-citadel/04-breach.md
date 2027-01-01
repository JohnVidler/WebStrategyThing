# The Citadel 4: breach

- **Trigger:** `Entered, { region: R_COURT, faction: F_YOU }`
- **Only if:** `breached === 0`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `breach` | Comms | Echo | You are inside the walls. The core is in the courtyard. |  |  |

## Mission logic

```js
on(Entered, { region: R_COURT, faction: F_YOU }, () => {
  if (breached === 0) {
    breached = 1;
    comms(S_BREACH, BOTTOM);
    sound(SND_BEACON);
  }
});
```
