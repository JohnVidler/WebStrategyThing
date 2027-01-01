# The Long Ridge 4: through

- **Trigger:** `Entered, { region: R_EAST_SIDE, faction: F_YOU }`
- **Only if:** `asked === 0`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `through` | Comms | Echo | You are through the ridges. Be careful: the rival is listening. |  |  |
| `prompt` | Choice | Echo | The Warden is offering terms. Hear them out, or fight on? |  |  |
| `opt_hear` | Answer | (game) | Hear the terms |  |  |
| `opt_fight` | Answer | (game) | Fight on |  |  |

## Mission logic

```js
on(Entered, { region: R_EAST_SIDE, faction: F_YOU }, () => {
  if (asked === 0) {
    asked = 1;
    objective(O_LANES, DONE);
    comms(S_THROUGH, BOTTOM);
    ask(S_PROMPT, S_OPT_HEAR, S_OPT_FIGHT);
  }
});
```
