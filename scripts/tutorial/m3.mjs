// Mission 3, Power Up: energy. TUTORIAL_CAMPAIGN.md section 6.
import { field, hero, label, mission, rough, say, terrain, unit, YOU } from './lib.mjs';

const W = 48;
const H = 48;
/** Rock: a ragged rim, two spurs that set the outpost apart from the base, and a few outcrops. */
const rock = (x, y) => {
  const edge = Math.min(x, y, W - 1 - x, H - 1 - y);
  if (edge === 0) return '3';
  if (edge === 1 && rough(x, y) < 0.55) return '2';
  for (const [cx, cy, r, h] of [[14, 1, 3, 2], [13, 17, 3, 3], [16, 19, 3, 2], [33, 4, 4, 3], [37, 14, 3, 2], [24, 28, 4, 2], [5, 26, 3, 3], [41, 33, 5, 4], [12, 39, 4, 2], [28, 41, 3, 2]]) {
    if (Math.hypot(x - cx, y - cy) < r - 1 + rough(x, y, 4) * 2) return String(h);
  }
  return '0';
};

export default mission({
  n: 3,
  id: '03-power-up',
  name: 'Power Up',
  description: 'Link your buildings, get through a night, and keep units charged.',
  briefing: {
    title: 'Power Up',
    story: ["An outpost has gone dark. Nothing's broken. It isn't connected, that's all."],
    objectives: ['Get power to the outpost', 'Keep it running at night'],
    tips: ['Comms, at the bottom of the screen, keeps every message.'],
  },
  terrain: terrain(W, H, rock),
  features: [
    { kind: 'vent', x: 23, y: 10 },
    { kind: 'vent', x: 33, y: 22 },
    { kind: 'shack', x: 17, y: 4 },
    { kind: 'ruin', x: 23, y: 4 },
    { kind: 'tank', x: 25, y: 12 },
    { kind: 'hall', x: 3, y: 16 },
    { kind: 'tank', x: 4, y: 3 },
    { kind: 'ruin', x: 31, y: 25 },
    { kind: 'shack', x: 9, y: 23 },
  ],
  matter: 1300,
  // A running day: midday at 42 s, dusk at 84 s, night to 120 s.
  climate: { skies: ['dry'], dayCycle: true, startTime: 0, windMin: 40, windMax: 60 },
  objects: [
    unit(YOU, 'HQ', 6, 6, 'HQ'),
    unit(YOU, 'Solar Array', 9, 6),
    // Dark and empty: nothing links it to the base.
    unit(YOU, 'Light Factory', 19, 7, 'Outpost_Factory', { energy: 0 }),
    unit(YOU, 'Harvester', 9, 11, 'Harvester_One'),
    unit(YOU, 'Harvester', 10, 11, 'Harvester_Two'),
    unit(YOU, 'Harvester', 11, 11, 'Harvester_Three'),
    hero(YOU, 'Builder', 7, 11, 'Tully'),
    hero(YOU, 'Scout', 20, 10, 'Pip', { energy: 20 }),
    unit(YOU, 'Scout', 18, 10, 'Scout_Two', { energy: 20 }),
    // Waits east of the outpost, clear of the Comms panel, until it is flattened.
    unit(YOU, 'Scout', 29, 11, 'Stranded'),
    field(13, 12, 1500),
    field(8, 14, 1500),
  ],
  starters: ['HQ', 'Harvester', 'Builder', 'Resource Silo', 'Power Pylon', 'Wind Turbine', 'Solar Array', 'Steam Plant', 'Small Energy Storage', 'Charging Pad', 'Light Factory', 'Scout'],
  regions: [
    { name: 'Outpost', x: 15, y: 3, w: 12, h: 12 },
    // A pylon anywhere in here reaches both the base and the factory.
    { name: 'Gap', x: 12, y: 8, w: 5, h: 4 },
    // The vent tiles themselves: a Steam Plant makes nothing anywhere else.
    { name: 'Vent', x: 23, y: 10, w: 1, h: 1 },
    { name: 'Far_Vent', x: 33, y: 22, w: 1, h: 1 },
  ],
  markers: [
    { name: 'Outpost', x: 21, y: 9 },
    { name: 'Vent', x: 23, y: 10 },
  ],
  objectives: {
    read: 'Open the Energy list',
    link: 'Build a Power Pylon between the base and the outpost',
    proof: 'Build a Scout at the outpost',
    steam: 'Build a Steam Plant on the vent',
    turbine: 'Build a Wind Turbine',
    storage: 'Build a Small Energy Storage',
    pad: 'Build a Charging Pad at the outpost',
    rescue: 'Rescue the stranded Scout (optional)',
  },
  lines: {
    welcome: say('marlow', 'plain', "That outpost is ours, and it's gone dark. Select its factory, and order a Scout.", 'Click the Light Factory, open Build Units, then click Scout'),
    tully_dark: say('tully', 'gentle', "Ugh, no power at all. It's completely dead."),
    read: say('marlow', 'plain', "Let's find out why. Hover over Energy, up top, to see what your whole base makes and uses.", 'While you do, each building shows the power it makes (+) or uses (-)'),
    gap: say('marlow', 'dry', "See the gap in the bar? That's the outpost, all on its own."),
    link: say('marlow', 'plain', "The outpost needs a link to your base. Have Tully build a Power Pylon halfway between them.", 'Select Tully, open Power, pick Power Pylon, click half way'),
    tully_link: say('tully', 'gentle', "Right away. Show me the spot, and I'll run the cable."),
    link_hint: label('Select Tully, choose Power Pylon, and place it inside the outline.'),
    proof: say('marlow', 'plain', "That's the link made. Now order a Scout from that factory, if you haven't already.", 'Click the Light Factory, open Build Units, then click Scout'),
    proof_hint: label('No Scout yet? Check that one is queued, and that the pylon reaches both sides.'),
    tully_lights: say('tully', 'gentle', "The lights are back on. Best sound in the world, that electrical hum."),
    pip_out: say('pip', 'bright', 'Finally! It was so dark in there.'),
    steam: say('marlow', 'plain', 'Now you need more power. Have Tully build a Steam Plant, right on top of that vent.', 'Select Tully, open Power, pick Steam Plant, then click the vent'),
    steam_hint: label('A Steam Plant only makes power on the vent itself. Place it right on top.'),
    tully_steam: say('tully', 'gentle', 'Nice and snug. Mind the steam.'),
    sunset: say('control', 'level', "Commander, this is Control. The sun's setting at your position. Expect solar output to fall."),
    night: say('control', 'level', "Control to ground. It's full night down there. Solar output is zero."),
    wind: say('marlow', 'dry', "Solar stops at night. Have Tully build a Wind Turbine, and an Energy Storage to save the spare.", 'With Tully selected, both are under Power'),
    night_hint: label('Keep both close to your other buildings, so they link up.'),
    tully_night: say('tully', 'gentle', "Generator's turning and storage is filling. Bring on the darkness..."),
    charge: say('marlow', 'plain', "Units run on batteries. Have Tully build a Charging Pad at the outpost, and they'll top themselves up automatically.", 'Select Tully, open Logistics, pick Charging Pad, then click inside the outline'),
    charge_low: say('marlow', 'plain', 'All units will attempt to recharge themselves when they get low.'),
    charge_far: say('marlow', 'plain', "But be careful, if they're too far from a pad they'll run empty before they make it back."),
    charge_hint: label('Place the Charging Pad inside the outline, close to the factory.'),
    stranded: say('marlow', 'concerned', "A Scout's gone flat. Select a charged unit, and send it to the flat one to share some energy.", 'Click a charged unit, then right-click the flat Scout'),
    rescued: say('marlow', 'warm', 'Up and moving. Kindly done.'),
    stranded_lost: say('control', 'level', "Commander, we've lost the signal from that Scout. It never got its power back."),
    pip_charge: say('pip', 'bright', 'Thanks for the jump!'),
    done: say('marlow', 'dry', "More bases die of a missing link than of gunfire. Yours won't."),
  },
  script: `// Power Up. step: 1 try it, 2 read, 3 link, 4 proof, 5 steam, 6 night, 7 charge, 8 waiting on the stranded Scout, 9 over.
// Each thing done is noted whenever it happens; the steps then skip what is already done.
let step = 1;
let move = 0;
let opened = 0;
let linked = 0;
let lit = 0;
let steamed = 0;
let turbine = 0;
let storage = 0;
let pad = 0;
let idle = 0;
let scouts = 2;
let dusk = 0;
let dusked = 0;
let rescue = 0;
let ring = 0;
let mark = 0;

on(Start, () => {
  immune(F_YOU, ON);
  arrow(U_OUTPOST_FACTORY);
  comms(S_WELCOME, BOTTOM);
});

on(Interface, { action: ACT_OPEN, part: UI_ENERGY }, () => {
  if (step >= 2) {
    if (opened === 0) {
      opened = 1;
      objective(O_READ, DONE);
    }
    if (ring > 0) {
      clearOverlay(ring);
      ring = 0;
    }
  }
});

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

on(Timer, { ids: [1] }, () => {
  if (rescue === 1) {
    rescue = 2;
    setEnergy(U_STRANDED, 0);
    objective(O_RESCUE, SHOWN);
    const id = arrow(U_STRANDED);
    mark = id;
    comms(S_STRANDED, CRITICAL);
  }
});
`,
});
