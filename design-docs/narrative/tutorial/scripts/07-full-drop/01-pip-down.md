# The Full Drop 1: pip down

- **Trigger:** `Landed, { faction: F_YOU }`
- **Only if:** `started === 0`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `pip_down` | Comms | Pip | bright | Pod down! We're down! |  |  |
| `welcome` | Comms | Sergeant Marlow | plain | Your Builder knows the plan, and your Harvesters are already working. |  |  |
| `yours` | Comms (waits) | Sergeant Marlow | warm | The rest is yours. Build up, hold your ground, then find their base and destroy it. |  |  |

## Mission logic

```js
on(Landed, { faction: F_YOU }, () => {
  if (started === 0) {
    started = 1;
    // The world runs on, so the pod lands and the Builder starts while the lines are said.
    cutscene(RUNNING);
    camera(MK_POD, 150, 8);
    comms(S_PIP_DOWN, BOTTOM);
    comms(S_WELCOME, BOTTOM);
    // The middle is still under fog: a marker gives the eye something to arrive at.
    const middle = poi(MK_MIDDLE);
    camera(MK_MIDDLE, 100, 30);
    commsWait(S_YOURS, BOTTOM);
    camera(MK_POD, 100, 20);
    clearPoi(middle);
    endCutscene();
    objective(O_DESTROY, SHOWN);
    objective(O_HQ, SHOWN);
    objective(O_HARVESTERS, SHOWN);
    objective(O_SILO, SHOWN);
    const spot = poi(MK_ENEMY_BASE);
    corner = spot;
  }
});
```
