# The Quiet Gate 1: briefing

- **Trigger:** `Landed, { faction: F_YOU }`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `briefing` | Comms | Warden | Quietly, Commander. Two patrols and a gun in the courtyard. Be fast, be light. |  |  |

## Mission logic

```js
on(Landed, { faction: F_YOU }, () => {
  comms(S_BRIEFING, BOTTOM);
  objective(O_COURT, SHOWN);
  objective(O_QUIET, SHOWN);
  poi(MK_COURT);
  after(4800, 1);
});
```
