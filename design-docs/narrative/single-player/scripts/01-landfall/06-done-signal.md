# Landfall 6: done signal

- **Trigger:** `Destroyed, { faction: F_LOCAL_FRAGMENT }`
- **Only if:** `finished === 0 && count(F_LOCAL_FRAGMENT, ANY, ANY) === 0`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `done_signal` | Cutscene | Echo | The local fragment has gone quiet. And you found the relay first: I will take you to what it is sending. |  | `signalled === 1` |
| `done` | Cutscene | Echo | The local fragment has gone quiet. Good work, Commander. The ridges are next. |  | `signalled === 0` |

## Mission logic

```js
on(Destroyed, { faction: F_LOCAL_FRAGMENT }, () => {
  if (finished === 0 && count(F_LOCAL_FRAGMENT, ANY, ANY) === 0) {
    finished = 1;
    objective(O_FRAGMENT, DONE);
    cutscene(RUNNING);
    if (signalled === 1) {
      say(S_DONE_SIGNAL);
    }
    if (signalled === 0) {
      say(S_DONE);
    }
    endCutscene();
    win();
  }
});
```
