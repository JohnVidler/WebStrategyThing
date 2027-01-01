# Power Up 2: tully lights

- **Trigger:** `Every, { ticks: 5 }`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `tully_lights` | Comms | Tully | gentle | The lights are back on. Best sound in the world, that electrical hum. |  | `step < 9` and `lit === 0 && count(F_YOU, C_SCOUT, R_OUTPOST) > scouts && (step !== 4 \|\| speaking() === 0)` and `alive(U_TULLY)` |
| `pip_out` | Comms | Pip | bright | Finally! It was so dark in there. |  | `step < 9` and `lit === 0 && count(F_YOU, C_SCOUT, R_OUTPOST) > scouts && (step !== 4 \|\| speaking() === 0)` |
| `tully_steam` | Comms | Tully | gentle | Nice and snug. Mind the steam. |  | `step < 9` and `steamed === 0 && count(F_YOU, C_STEAM_PLANT, R_VENT) + count(F_YOU, C_STEAM_PLANT, R_FAR_VENT) > 0` and `alive(U_TULLY)` |
| `tully_dark` | Comms | Tully | gentle | Ugh, no power at all. It's completely dead. |  | `step < 9` and `otherwise` and `idle >= 150 \|\| linked === 1` and `alive(U_TULLY)` |
| `tully_night` | Comms | Tully | gentle | Generator's turning and storage is filling. Bring on the darkness... |  | `step < 9` and `step === 6 && turbine === 1 && storage === 1` and `alive(U_TULLY)` |
| `read` | Comms | Sergeant Marlow | plain | Let's find out why. Hover over Energy, up top, to see what your whole base makes and uses. | While you do, each building shows the power it makes (+) or uses (-) | `step < 9` and `move === 1` and `step === 1 && linked === 0` |
| `gap` | Comms | Sergeant Marlow | dry | See the gap in the bar? That's the outpost, all on its own. |  | `step < 9` and `move === 1` and `step === 1 && linked === 0` |
| `link` | Comms | Sergeant Marlow | plain | The outpost needs a link to your base. Have Tully build a Power Pylon halfway between them. | Select Tully, open Power, pick Power Pylon, click half way | `step < 9` and `move === 1` and `linked === 0` |
| `tully_link` | Comms | Tully | gentle | Right away. Show me the spot, and I'll run the cable. |  | `step < 9` and `move === 1` and `linked === 0` and `alive(U_TULLY)` |
| `proof` | Comms | Sergeant Marlow | plain | That's the link made. Now order a Scout from that factory, if you haven't already. | Click the Light Factory, open Build Units, then click Scout | `step < 9` and `move === 1` and `lit === 0` |
| `steam` | Comms | Sergeant Marlow | plain | Now you need more power. Have Tully build a Steam Plant, right on top of that vent. | Select Tully, open Power, pick Steam Plant, then click the vent | `step < 9` and `move === 1` and `steamed === 0` |
| `charge` | Comms | Sergeant Marlow | plain | Units run on batteries. Have Tully build a Charging Pad at the outpost, and they'll top themselves up automatically. | Select Tully, open Logistics, pick Charging Pad, then click inside the outline | `step < 9` and `move === 1` and `pad === 0` |
| `charge_low` | Comms | Sergeant Marlow | plain | All units will attempt to recharge themselves when they get low. |  | `step < 9` and `move === 1` and `pad === 0` |
| `charge_far` | Comms | Sergeant Marlow | plain | But be careful, if they're too far from a pad they'll run empty before they make it back. |  | `step < 9` and `move === 1` and `pad === 0` |
| `sunset` | Comms | Control | level | Commander, this is Control. The sun's setting at your position. Expect solar output to fall. |  | `step < 9` and `step === 6 && dusk === 1 && speaking() === 0 && (time() % 1200 >= 840 \|\| idle >= 50)` and `time() % 1200 >= 840` and `time() % 1200 < 940` |
| `night` | Comms | Control | level | Control to ground. It's full night down there. Solar output is zero. |  | `step < 9` and `step === 6 && dusk === 1 && speaking() === 0 && (time() % 1200 >= 840 \|\| idle >= 50)` and `time() % 1200 >= 840` and `otherwise` |
| `wind` | Comms | Sergeant Marlow | dry | Solar stops at night. Have Tully build a Wind Turbine, and an Energy Storage to save the spare. | With Tully selected, both are under Power | `step < 9` and `step === 6 && dusk === 1 && speaking() === 0 && (time() % 1200 >= 840 \|\| idle >= 50)` |
| `sunset` | Comms | Control | level | Commander, this is Control. The sun's setting at your position. Expect solar output to fall. |  | `step < 9` and `step >= 6 && dusk === 0 && dusked === 0 && time() % 1200 >= 840 && speaking() === 0` |
| `rescued` | Comms | Sergeant Marlow | warm | Up and moving. Kindly done. |  | `step < 9` and `rescue === 2 && inRegion(U_STRANDED, R_OUTPOST)` |
| `stranded_lost` | Comms | Control | level | Commander, we've lost the signal from that Scout. It never got its power back. |  | `step < 9` and `rescue === 2 && alive(U_STRANDED) === 0` |
| `link_hint` | Hint | (game) |  | Select Tully, choose Power Pylon, and place it inside the outline. |  | `step < 9` and `(step === 4 \|\| step === 3 \|\| step === 5 \|\| step === 7 \|\| (step === 6 && dusk === 0)) && move === 0` and `step === 3 && idle >= 450` |
| `proof_hint` | Hint | (game) |  | No Scout yet? Check that one is queued, and that the pylon reaches both sides. |  | `step < 9` and `(step === 4 \|\| step === 3 \|\| step === 5 \|\| step === 7 \|\| (step === 6 && dusk === 0)) && move === 0` and `step === 4 && idle >= 300` |
| `steam_hint` | Hint | (game) |  | A Steam Plant only makes power on the vent itself. Place it right on top. |  | `step < 9` and `(step === 4 \|\| step === 3 \|\| step === 5 \|\| step === 7 \|\| (step === 6 && dusk === 0)) && move === 0` and `step === 5 && (idle >= 450)` |
| `night_hint` | Hint | (game) |  | Keep both close to your other buildings, so they link up. |  | `step < 9` and `(step === 4 \|\| step === 3 \|\| step === 5 \|\| step === 7 \|\| (step === 6 && dusk === 0)) && move === 0` and `step === 6 && idle >= 600` |
| `charge_hint` | Hint | (game) |  | Place the Charging Pad inside the outline, close to the factory. |  | `step < 9` and `(step === 4 \|\| step === 3 \|\| step === 5 \|\| step === 7 \|\| (step === 6 && dusk === 0)) && move === 0` and `step === 7 && idle >= 450` |
| `pip_charge` | Comms | Pip | bright | Thanks for the jump! |  | `step < 9` and `step === 8 && rescue === 3` and `alive(U_PIP) && alive(U_STRANDED)` |
| `done` | Comms (waits) | Sergeant Marlow | dry | More bases die of a missing link than of gunfire. Yours won't. |  | `step < 9` and `step === 8 && rescue === 3` |

## Mission logic

```js
on(Every, { ticks: 5 }, () => {
  // Energy that is not this mission's lesson yet: nobody runs flat. The two parked Scouts stay low until there is a pad.
  setEnergy(U_TULLY, 100);
  setEnergy(U_HARVESTER_ONE, 100);
  setEnergy(U_HARVESTER_TWO, 100);
  setEnergy(U_HARVESTER_THREE, 100);
  if (count(F_YOU, C_CHARGING_PAD, ANY) === 0) {
    setEnergy(U_PIP, 20);
    setEnergy(U_SCOUT_TWO, 20);
  }
  if (rescue === 0) {
    setEnergy(U_STRANDED, 100);
  }

  if (step < 9) {
    move = 0;
    if (lit === 0 && count(F_YOU, C_SCOUT, R_OUTPOST) < scouts) {
      scouts = count(F_YOU, C_SCOUT, R_OUTPOST);
    }
    // In the proof step the Scout waits for Marlow to finish asking for it.
    if (lit === 0 && count(F_YOU, C_SCOUT, R_OUTPOST) > scouts && (step !== 4 || speaking() === 0)) {
      lit = 1;
      linked = 1;
      objective(O_LINK, DONE);
      objective(O_PROOF, DONE);
      if (alive(U_TULLY)) {
        comms(S_TULLY_LIGHTS, BOTTOM);
      }
      comms(S_PIP_OUT, BOTTOM);
    }
    if (linked === 0 && count(F_YOU, C_POWER_PYLON, R_GAP) > 0) {
      linked = 1;
      objective(O_LINK, DONE);
    }
    if (steamed === 0 && count(F_YOU, C_STEAM_PLANT, R_VENT) + count(F_YOU, C_STEAM_PLANT, R_FAR_VENT) > 0) {
      steamed = 1;
      objective(O_STEAM, DONE);
      if (alive(U_TULLY)) {
        comms(S_TULLY_STEAM, BOTTOM);
      }
    }
    if (turbine === 0 && count(F_YOU, C_WIND_TURBINE, ANY) > 0) {
      turbine = 1;
      objective(O_TURBINE, DONE);
    }
    if (storage === 0 && count(F_YOU, C_SMALL_ENERGY_STORAGE, ANY) > 0) {
      storage = 1;
      objective(O_STORAGE, DONE);
    }
    if (pad === 0 && count(F_YOU, C_CHARGING_PAD, R_OUTPOST) > 0) {
      pad = 1;
      objective(O_PAD, DONE);
    }

    if (step >= 2) {
      idle = idle + 5;
    } else {
      idle = idle + 5;
      if (idle >= 150 || linked === 1) {
        if (alive(U_TULLY)) {
          comms(S_TULLY_DARK, BOTTOM);
        }
        move = 1;
      }
    }
    // The player's browser reports the list opening, so there is another way on: the next step, after a long wait.
    if (step === 2 && (opened === 1 || linked === 1 || idle >= 400)) {
      move = 1;
    }
    if ((step === 3 && linked === 1) || (step === 4 && lit === 1) || (step === 5 && steamed === 1) || (step === 7 && pad === 1)) {
      move = 1;
    }
    if (step === 6 && turbine === 1 && storage === 1) {
      if (alive(U_TULLY)) {
        comms(S_TULLY_NIGHT, BOTTOM);
      }
      move = 1;
    }

    if (move === 1) {
      clearOverlay(ANY);
      clearPoi(ANY);
      ring = 0;
      idle = 0;
      // The rescue may still be on: its arrow stays through the next step's clearing.
      if (rescue === 2) {
        const again = arrow(U_STRANDED);
        mark = again;
      }
      if (step === 1 && linked === 0) {
        step = 2;
        objective(O_READ, SHOWN);
        const id = point(UI_ENERGY);
        ring = id;
        comms(S_READ, BOTTOM);
        comms(S_GAP, BOTTOM);
      } else if (linked === 0) {
        step = 3;
        objective(O_LINK, SHOWN);
        highlight(R_GAP);
        point(UI_BUILD);
        comms(S_LINK, BOTTOM);
        if (alive(U_TULLY)) {
          comms(S_TULLY_LINK, BOTTOM);
        }
      } else if (lit === 0) {
        step = 4;
        objective(O_PROOF, SHOWN);
        arrow(U_OUTPOST_FACTORY);
        comms(S_PROOF, BOTTOM);
      } else if (steamed === 0) {
        step = 5;
        objective(O_STEAM, SHOWN);
        poi(MK_VENT);
        highlight(R_VENT);
        point(UI_BUILD);
        comms(S_STEAM, BOTTOM);
      } else if (turbine === 0 || storage === 0) {
        step = 6;
        dusk = 1;
      } else if (pad === 0) {
        step = 7;
        objective(O_PAD, SHOWN);
        highlight(R_OUTPOST);
        point(UI_SELECTION);
        comms(S_CHARGE, BOTTOM);
        comms(S_CHARGE_LOW, BOTTOM);
        comms(S_CHARGE_FAR, BOTTOM);
      } else {
        step = 8;
      }
    }

    // Night: the step begins at dusk (at once if it is dark already), or a few seconds after the last step if dusk is far off.
    if (step === 6 && dusk === 1 && speaking() === 0 && (time() % 1200 >= 840 || idle >= 50)) {
      dusk = 0;
      idle = 0;
      objective(O_TURBINE, SHOWN);
      objective(O_STORAGE, SHOWN);
      if (turbine === 1) {
        objective(O_TURBINE, DONE);
      }
      if (storage === 1) {
        objective(O_STORAGE, DONE);
      }
      point(UI_ENERGY);
      if (time() % 1200 >= 840) {
        dusked = 1;
        if (time() % 1200 < 940) {
          comms(S_SUNSET, BOTTOM);
        } else {
          comms(S_NIGHT, BOTTOM);
        }
      }
      comms(S_WIND, BOTTOM);
    }
    if (step >= 6 && dusk === 0 && dusked === 0 && time() % 1200 >= 840 && speaking() === 0) {
      dusked = 1;
      comms(S_SUNSET, BOTTOM);
    }

    // The stranded Scout: fifteen seconds into the charging step, or as soon as the pad is up, but never while Marlow is still explaining.
    if (rescue === 0 && speaking() === 0 && ((step === 7 && idle >= 150) || step === 8)) {
      rescue = 1;
      // It sets off for the outpost and is emptied a moment later, so it carries on there once someone shares their charge.
      order(U_STRANDED, MOVE, MK_OUTPOST);
      after(3, 1);
    }
    if (rescue === 2 && inRegion(U_STRANDED, R_OUTPOST)) {
      rescue = 3;
      clearOverlay(mark);
      objective(O_RESCUE, DONE);
      comms(S_RESCUED, BOTTOM);
    }
    if (rescue === 2 && alive(U_STRANDED) === 0) {
      rescue = 3;
      objective(O_RESCUE, FAILED);
      comms(S_STRANDED_LOST, BOTTOM);
    }

    if ((step === 4 || step === 3 || step === 5 || step === 7 || (step === 6 && dusk === 0)) && move === 0) {
      if (step === 3 && idle >= 450) {
        hint(S_LINK_HINT);
        idle = 0;
      }
      if (step === 4 && idle >= 300) {
        hint(S_PROOF_HINT);
        idle = 0;
      }
      if (step === 5 && (idle >= 450)) {
        hint(S_STEAM_HINT);
        idle = 0;
      }
      if (step === 6 && idle >= 600) {
        hint(S_NIGHT_HINT);
        idle = 0;
      }
      if (step === 7 && idle >= 450) {
        hint(S_CHARGE_HINT);
        idle = 0;
      }
    }

    if (step === 8 && rescue === 3) {
      step = 9;
      clearOverlay(ANY);
      clearPoi(ANY);
      if (alive(U_PIP) && alive(U_STRANDED)) {
        comms(S_PIP_CHARGE, CRITICAL);
      }
      commsWait(S_DONE, CRITICAL);
      win();
    }
  }
});
```
