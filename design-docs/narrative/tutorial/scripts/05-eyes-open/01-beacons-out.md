# Eyes Open 1: beacons out

- **Trigger:** `Start`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `beacons_out` | Comms | Control | level | Commander, this is Control. Three beacons have gone silent, and we can't see why from up here. |  |  |
| `welcome` | Comms | Sergeant Marlow | dry | No sunrise today. Pip, you're with us. |  |  |
| `pip_dark` | Comms | Pip | bright | In the dark? Yes! |  |  |
| `minimap` | Comms | Sergeant Marlow | plain | Check the small map, top left. Black is where we've never been. Dim is where we have. | Click or drag on the minimap to look around |  |
| `pathfinder` | Comms | Sergeant Marlow | dry | A Pathfinder is fast, unarmed and sees a long way. Order one from your Light Factory. | Click the Light Factory, open Build Units, then click Pathfinder |  |

## Mission logic

```js
on(Start, () => {
  objective(O_PATHFINDER, SHOWN);
  const m = point(UI_MINIMAP);
  map = m;
  const s = point(UI_SIGHT);
  sight = s;
  comms(S_BEACONS_OUT, BOTTOM);
  comms(S_WELCOME, BOTTOM);
  comms(S_PIP_DARK, BOTTOM);
  comms(S_MINIMAP, BOTTOM);
  comms(S_PATHFINDER, BOTTOM);
  after(450, 1);
  after(900, 2);
});
```
