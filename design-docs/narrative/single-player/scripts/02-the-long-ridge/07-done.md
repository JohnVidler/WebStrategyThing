# The Long Ridge 7: done

- **Trigger:** `Destroyed, { faction: F_RIVAL_FRAGMENT }`
- **Only if:** `finished === 0 && spared === 0 && count(F_RIVAL_FRAGMENT, ANY, ANY) === 0`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `done` | Comms | Echo | The rival fragment is silent. The Citadel is next, and its four gates are all that is left. |  |  |

## Mission logic

```js
on(Destroyed, { faction: F_RIVAL_FRAGMENT }, () => {
  if (finished === 0 && spared === 0 && count(F_RIVAL_FRAGMENT, ANY, ANY) === 0) {
    finished = 1;
    objective(O_LANES, DONE);
    objective(O_RIVAL, DONE);
    comms(S_DONE, BOTTOM);
    win();
  }
});
```
