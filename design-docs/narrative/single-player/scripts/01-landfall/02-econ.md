# Landfall 2: econ

- **Trigger:** `Held, { faction: F_YOU, what: UNITS, class: C_HARVESTER, atLeast: 3 }`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `econ` | Hint | Echo | Three harvesters at work. That is an economy. |  |  |

## Mission logic

```js
on(Held, { faction: F_YOU, what: UNITS, class: C_HARVESTER, atLeast: 3 }, () => {
  objective(O_ECON, DONE);
  hint(S_ECON);
});
```
