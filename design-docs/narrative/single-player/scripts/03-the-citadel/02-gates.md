# The Citadel 2: gates

- **Trigger:** `Timer, { ids: [1] }`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `gates` | Hint | Echo | Every gate is covered by a turret pair. Whichever you choose, they get the first shot. |  |  |

## Mission logic

```js
on(Timer, { ids: [1] }, () => {
  hint(S_GATES);
  highlight(R_GATE_NORTH);
  highlight(R_GATE_SOUTH);
  highlight(R_GATE_WEST);
  highlight(R_GATE_EAST);
});
```
