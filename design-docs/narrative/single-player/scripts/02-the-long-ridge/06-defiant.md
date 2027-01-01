# The Long Ridge 6: defiant

- **Trigger:** `PlayerChoice, { choice: 2 }`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `defiant` | Comms | Warden | Then come and take it. Every raider I have will meet you at my gate. |  |  |

## Mission logic

```js
on(PlayerChoice, { choice: 2 }, () => {
  comms(S_DEFIANT, BOTTOM);
  aiPace(F_RIVAL_FRAGMENT, 60);
  aiAttack(F_RIVAL_FRAGMENT, MK_DROP);
});
```
