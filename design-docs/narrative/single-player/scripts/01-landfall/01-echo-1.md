# Landfall 1: echo 1

- **Trigger:** `Landed, { faction: F_YOU }`

## Lines

| String | Shown as | Speaker | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- |
| `echo_1` | Cutscene | Echo | You made it down. I am Echo, a relay that stayed awake. This is your drop site: the headquarters will rise right here. |  |  |
| `echo_2` | Cutscene | Echo | There is matter in these fields: harvesters first, then anything you like. And there is an old relay of mine to the north east. Something there is still sending. |  |  |

## Mission logic

```js
on(Landed, { faction: F_YOU }, () => {
  cutscene();
  camera(MK_DROP, 140, 20);
  say(S_ECHO_1);
  camera(MK_RELAY, 90, 40);
  poi(MK_RELAY);
  say(S_ECHO_2);
  endCutscene();
  objective(O_ECON, SHOWN);
  objective(O_FRAGMENT, SHOWN);
  objective(O_RELAY, SHOWN);
  after(1500, 1);
  after(2400, 2);
});
```
