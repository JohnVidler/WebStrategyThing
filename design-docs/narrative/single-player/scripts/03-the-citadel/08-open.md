# The Citadel 8: open

- **Trigger:** `PlayerChoice, { choice: 1 }`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `open` | Cutscene | Echo | Open, then. Everything the fragments hoarded will flow again. It will be loud for a while. |  |  |

## Mission logic

```js
on(PlayerChoice, { choice: 1 }, () => {
  cutscene(RUNNING);
  say(S_OPEN);
  endCutscene();
  win();
});
```
