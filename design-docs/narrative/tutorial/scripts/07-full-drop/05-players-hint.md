# The Full Drop 5: players hint

- **Trigger:** `Destroyed, {}`
- **Only if:** `over === 0 && saidPlayers === 0`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `players_hint` | Hint | (game) | The Players table, top right, shows how both sides are doing. |  |  |

## Mission logic

```js
on(Destroyed, {}, () => {
  if (over === 0 && saidPlayers === 0) {
    saidPlayers = 1;
    const ring = point(UI_PLAYERS);
    playersRing = ring;
    hint(S_PLAYERS_HINT);
    after(150, 6);
  }
});
```
