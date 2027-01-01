# The Citadel 1: briefing

- **Trigger:** `Landed, { faction: F_YOU }`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `briefing` | Comms | Echo | This is the last of it, Commander: the Citadel core at the centre, and the fragment in the far corner. Four gates, four ways in. |  |  |

## Mission logic

```js
on(Landed, { faction: F_YOU }, () => {
  comms(S_BRIEFING, BOTTOM);
  objective(O_CORE, SHOWN);
  objective(O_FRAGMENT, SHOWN);
  poi(MK_CITADEL);
  after(600, 1);
  after(2400, 2);
});
```
