# The Citadel 7: prompt

- **Trigger:** `Destroyed, { unit: U_CITADEL_CORE }`
- **Only if:** `core === 1 && finished === 0 && count(F_THE_FRAGMENT, ANY, ANY) === 0`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `prompt` | Choice | Echo | It is over, Commander. The network is yours to set: open the partitions, or seal them for safety? |  |  |
| `opt_open` | Answer | (game) | Open the partitions |  |  |
| `opt_seal` | Answer | (game) | Seal them |  |  |

## Mission logic

```js
on(Destroyed, { unit: U_CITADEL_CORE }, () => {
  if (core === 1 && finished === 0 && count(F_THE_FRAGMENT, ANY, ANY) === 0) {
    finished = 1;
    objective(O_FRAGMENT, DONE);
    ask(S_PROMPT, S_OPT_OPEN, S_OPT_SEAL);
  }
});
```
