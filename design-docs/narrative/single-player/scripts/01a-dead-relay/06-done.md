# The Dead Relay 6: done

- **Trigger:** `Every, { ticks: 50 }`
- **Only if:** `time() >= 2390`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `done` | Comms | Echo | Upload complete. I know where the fragment keeps its signal now: the long ridge, east of here. |  |  |

## Mission logic

```js
on(Every, { ticks: 50 }, () => {
  if (time() >= 2390) {
    objective(O_HOLD, DONE);
    comms(S_DONE, BOTTOM);
    disable(T_UPLOAD);
  }
});
```
