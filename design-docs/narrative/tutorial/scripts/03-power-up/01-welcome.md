# Power Up 1: welcome

- **Trigger:** `Start`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `welcome` | Comms | Sergeant Marlow | plain | That outpost is ours, and it's gone dark. Select its factory, and order a Scout. | Click the Light Factory, open Build Units, then click Scout |  |

## Mission logic

```js
on(Start, () => {
  immune(F_YOU, ON);
  arrow(U_OUTPOST_FACTORY);
  comms(S_WELCOME, BOTTOM);
});
```
