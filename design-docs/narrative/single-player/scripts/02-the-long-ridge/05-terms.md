# The Long Ridge 5: terms

- **Trigger:** `PlayerChoice, { choice: 1 }`
- **Only if:** `spared === 0`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `terms` | Cutscene | Warden | Wise. My raiders are standing down. Follow the quiet gate and you will not meet a single sentry. |  |  |

## Mission logic

```js
on(PlayerChoice, { choice: 1 }, () => {
  if (spared === 0) {
    spared = 1;
    aiOff(F_RIVAL_FRAGMENT);
    next(L_03A_THE_QUIET_GATE);
    objective(O_RIVAL, DONE);
    cutscene(RUNNING);
    say(S_TERMS);
    endCutscene();
    win();
  }
});
```
