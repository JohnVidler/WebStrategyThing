# The Full Drop 4: pip found

- **Trigger:** `Seen, {}`
- **Only if:** `over === 0`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `pip_found` | Comms | Pip | hushed | Found them. That's... a lot of lights. |  |  |
| `attack_base` | Comms | Sergeant Marlow | brisk | That's their base. Gather your fighters, charge up, then attack-move in together. | Select them, press [key orderAttack], then click the drone base |  |

## Mission logic

```js
on(Seen, {}, () => {
  if (over === 0) {
    comms(S_PIP_FOUND, BOTTOM);
    comms(S_ATTACK_BASE, BOTTOM);
  }
});
```
