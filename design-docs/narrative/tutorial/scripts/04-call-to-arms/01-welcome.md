# Call to Arms 1: welcome

- **Trigger:** `Start`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `welcome` | Comms | Sergeant Marlow | brisk | The drones have dug in to the south east. We're going to dig them out. |  |  |
| `factory` | Comms | Sergeant Marlow | dry | First, a factory. Have Tully build a Light Factory near your other buildings, so it has power. | Select Tully, open Production, pick Light Factory, then click the ground |  |
| `tully_flat` | Comms | Tully | gentle | Somewhere flat, please. |  |  |

## Mission logic

```js
on(Start, () => {
  objective(O_FACTORY, SHOWN);
  comms(S_WELCOME, BOTTOM);
  comms(S_FACTORY, BOTTOM);
  comms(S_TULLY_FLAT, BOTTOM);
  after(450, 1);
  after(3000, 2);
});
```
