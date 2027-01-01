# Call to Arms 6: grist two

- **Trigger:** `Every, { ticks: 5 }`
- **Only if:** `tanks === 1 && step < 5 && count(F_YOU, C_TANK, ANY) >= 2`
- **Note:** The factory, the muster and the assault, from the state of the world twice a second.

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `grist_two` | Comms | Grist | weary | Two of us. Luxury. |  |  |

## Mission logic

```js
on(Every, { ticks: 5 }, () => {
  if (tanks === 1 && step < 5 && count(F_YOU, C_TANK, ANY) >= 2) {
    tanks = 2;
    comms(S_GRIST_TWO, BOTTOM);
  }
});
```
