# The Dead Relay 5: one minute

- **Trigger:** `Timer, { ids: [4] }`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `one_minute` | Hint | Echo | One minute of upload left. |  |  |

## Mission logic

```js
on(Timer, { ids: [4] }, () => {
  hint(S_ONE_MINUTE);
});
```
