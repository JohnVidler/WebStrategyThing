# The Citadel 5: core down

- **Trigger:** `Destroyed, { unit: U_CITADEL_CORE }`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `core_down` | Hint | Echo | The Citadel core is silent. Now finish the fragment. |  |  |

## Mission logic

```js
on(Destroyed, { unit: U_CITADEL_CORE }, () => {
  core = 1;
  objective(O_CORE, DONE);
  effect(FX_EXPLOSION, MK_CITADEL, 6);
  sound(SND_RUMBLE);
  hint(S_CORE_DOWN);
});
```
