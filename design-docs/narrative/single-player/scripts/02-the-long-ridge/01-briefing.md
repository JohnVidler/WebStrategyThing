# The Long Ridge 1: briefing

- **Trigger:** `Landed, { faction: F_YOU }`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `briefing` | Comms | Echo | Two ridges, three lanes, one rival. They have armoured raiders; plates and cannons are open to you here. |  |  |

## Mission logic

```js
on(Landed, { faction: F_YOU }, () => {
  comms(S_BRIEFING, BOTTOM);
  objective(O_LANES, SHOWN);
  objective(O_RIVAL, SHOWN);
  poi(MK_CENTRE_GAP);
  poi(MK_NORTH_LANE);
  after(1800, 1);
  after(2700, 2);
});
```
