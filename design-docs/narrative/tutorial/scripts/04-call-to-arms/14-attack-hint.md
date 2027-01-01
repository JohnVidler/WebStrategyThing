# Call to Arms 14: attack hint

- **Trigger:** `Timer, { ids: [7] }`
- **Only if:** `sent === 1 && step < 9`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `attack_hint` | Hint | (game) | Select your Scouts, press [key orderAttack], then click the drones on the road. |  |  |

## Mission logic

```js
on(Timer, { ids: [7] }, () => {
  if (sent === 1 && step < 9) {
    hint(S_ATTACK_HINT);
    after(400, 7);
  }
});
```
