# Eyes Open 11: seven searching

- **Trigger:** `Damaged, { class: C_LASER_TURRET, faction: F_TRAINING_DRONES }`
- **Only if:** `hit === 0 && step < 9`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `seven_searching` | Comms | Seven | machine | Damage detected. Source not found. Searching. |  |  |

## Mission logic

```js
on(Damaged, { class: C_LASER_TURRET, faction: F_TRAINING_DRONES }, () => {
  if (hit === 0 && step < 9) {
    hit = 1;
    comms(S_SEVEN_SEARCHING, BOTTOM);
  }
});
```
