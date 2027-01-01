# The Citadel 6: prompt

- **Trigger:** `Destroyed, { faction: F_THE_FRAGMENT }`
- **Only if:** `finished === 0 && core === 1 && count(F_THE_FRAGMENT, ANY, ANY) === 0`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `prompt` | Choice | Echo | It is over, Commander. The network is yours to set: open the partitions, or seal them for safety? |  |  |
| `opt_open` | Answer | (game) | Open the partitions |  |  |
| `opt_seal` | Answer | (game) | Seal them |  |  |

## Mission logic

```js
on(Destroyed, { faction: F_THE_FRAGMENT }, () => {
  if (finished === 0 && core === 1 && count(F_THE_FRAGMENT, ANY, ANY) === 0) {
    finished = 1;
    objective(O_FRAGMENT, DONE);
    ask(S_PROMPT, S_OPT_OPEN, S_OPT_SEAL);
  }
});
```
