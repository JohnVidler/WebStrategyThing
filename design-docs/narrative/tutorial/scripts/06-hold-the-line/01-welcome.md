# Hold the Line 1: welcome

- **Trigger:** `Start`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `welcome` | Comms | Sergeant Marlow | brisk | That beacon guides every pod on this range. The drones want it gone. |  |  |
| `tully_beacon` | Comms | Tully | concerned | I built that beacon. |  | `alive(U_TULLY)` |
| `turrets` | Comms | Sergeant Marlow | brisk | Everything has to come through that gap. Have Tully build two Laser Turrets there, near a pylon. | Click Tully, your Builder. Open Defence, choose Laser Turret, then click inside the outline. A gap in the Energy bar means one is not linked |  |

## Mission logic

```js
on(Start, () => {
  objective(O_TURRETS, SHOWN);
  arrow(U_RIDGE_BEACON);
  highlight(R_MID_GAP);
  point(UI_ENERGY);
  comms(S_WELCOME, BOTTOM);
  if (alive(U_TULLY)) {
    comms(S_TULLY_BEACON, BOTTOM);
  }
  comms(S_TURRETS, BOTTOM);
  after(450, 1);
  after(2400, 2);
});
```
