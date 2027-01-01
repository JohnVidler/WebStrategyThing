# The Quiet Gate 6: time

- **Trigger:** `Timer, { ids: [1] }`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `time` | Hint | Warden | Two minutes left before the guard changes. |  |  |

## Mission logic

```js
on(Timer, { ids: [1] }, () => {
  hint(S_TIME);
  sound(SND_ALARM);
});
```
