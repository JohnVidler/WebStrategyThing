# The Dead Relay 1: briefing

- **Trigger:** `Landed, { faction: F_YOU }`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `briefing` | Comms | Echo | Four minutes of power, Commander. Keep the relay pylon standing and I will do the rest. |  |  |

## Mission logic

```js
on(Landed, { faction: F_YOU }, () => {
  comms(S_BRIEFING, BOTTOM);
  objective(O_HOLD, SHOWN);
  arrow(U_RELAY_CORE);
  highlight(R_RELAY_YARD);
  after(600, 1);
  after(1000, 2);
  after(1500, 3);
  after(1800, 4);
});
```
