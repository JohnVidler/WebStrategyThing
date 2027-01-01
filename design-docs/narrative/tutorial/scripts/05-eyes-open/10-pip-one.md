# Eyes Open 10: pip one

- **Trigger:** `Seen, {}, (id) => {`
- **Only if:** `step === 2 && (id === one || id === two || id === three)`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `pip_one` | Comms | Pip | bright | Got one! |  | `found === 1` |
| `one` | Comms | Sergeant Marlow | plain | That's one. |  | `found === 1` |
| `pip_two` | Comms | Pip | bright | That's two! |  | `found === 2` |
| `two` | Comms | Sergeant Marlow | plain | Two. Keep going. |  | `found === 2` |
| `pip_three` | Comms | Pip | bright | Three! ... There's something behind that ridge. |  | `found === 3` |
| `three` | Comms | Sergeant Marlow | hushed | Three. And something behind that ridge. |  | `found === 3` |

## Mission logic

```js
on(Seen, {}, (id) => {
  if (step === 2 && (id === one || id === two || id === three)) {
    found = found + 1;
    if (found === 1) {
      if (alive(U_PIP)) { comms(S_PIP_ONE, BOTTOM); } else { comms(S_ONE, BOTTOM); }
    }
    if (found === 2) {
      if (alive(U_PIP)) { comms(S_PIP_TWO, BOTTOM); } else { comms(S_TWO, BOTTOM); }
    }
    if (found === 3) {
      if (alive(U_PIP)) { comms(S_PIP_THREE, BOTTOM); } else { comms(S_THREE, BOTTOM); }
    }
  }
});
```
