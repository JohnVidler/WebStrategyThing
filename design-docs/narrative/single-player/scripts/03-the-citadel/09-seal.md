# The Citadel 9: seal

- **Trigger:** `PlayerChoice, { choice: 2 }`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `seal` | Cutscene | Echo | Sealed. Quiet, and safe, and each fragment on its own. Perhaps that is wiser. |  |  |

## Mission logic

```js
on(PlayerChoice, { choice: 2 }, () => {
  cutscene(RUNNING);
  say(S_SEAL);
  endCutscene();
  win();
});
```
