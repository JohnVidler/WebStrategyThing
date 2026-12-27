// Mission 4, Call to Arms: build a force, gather it and win a fight with it. TUTORIAL_CAMPAIGN.md section 6.
import { FIGHTER_PROGRAM } from '../../packages/engine/src/index.ts';
import { DRONES, field, hero, label, mission, rough, say, terrain, unit, YOU } from './lib.mjs';

const W = 56;
const H = 56;
const OUTCROPS = [[32, 10, 3, 3], [10, 33, 3.5, 3], [19, 33, 2.5, 2], [33, 19, 2.5, 2], [47, 26, 3.5, 3], [52, 34, 2.5, 2], [27, 48, 3.5, 3], [22, 27, 2, 2], [6, 27, 2.5, 3]];
/**
 * Rock: a ragged rim, two ridges across the road half way (the choke is the gap between them) and broken ground in the
 * far corners. `u` runs along the road from the base to the outpost, `v` across it.
 */
const rock = (x, y) => {
  const edge = Math.min(x, y, W - 1 - x, H - 1 - y);
  if (edge === 0) return '3';
  if (edge === 1 && rough(x, y) < 0.55) return '2';
  const u = x + y;
  const v = x - y;
  // The two ridges, thick in the middle and frayed at the edges, leaving the road open.
  const depth = 3 - Math.abs(u - 60) + (rough(x, y, 3) < 0.45 ? -1 : 0);
  if (depth >= 0 && Math.abs(v) > 6 + Math.floor(rough(x, y, 5) * 2)) return depth >= 2 ? '4' : '2';
  // The south west and north east corners.
  if ((x < 20 && y > 38 && y - x > 26 + rough(x, y, 7) * 4) || (y < 18 && x > 38 && x - y > 28 + rough(x, y, 9) * 4)) return rough(x, y, 11) < 0.5 ? '4' : '3';
  // Outcrops either side of the road, so the ground between the base and the outpost looks like somewhere.
  for (const [cx, cy, r, h] of OUTCROPS) {
    const d = Math.hypot(x - cx, y - cy) + rough(x, y, 13) * 1.6;
    if (d < r) return d < r - 1.6 ? String(h) : '1';
  }
  return '0';
};

// The guns stand towards the road and the drones behind them. The turrets are worn (60%): measured, so that two Tanks and
// six Scouts bring about half of themselves home (packages/server/test/training04.test.ts).
const OUTPOST = [
  unit(DRONES, 'Laser Turret', 42, 44, 'Turret_South', { hp: 60 }),
  unit(DRONES, 'Laser Turret', 44, 42, 'Turret_North', { hp: 60 }),
  unit(DRONES, 'Wind Turbine', 44, 44, 'Outpost_Turbine'),
  unit(DRONES, 'Charging Pad', 46, 45, 'Outpost_Pad'),
  unit(DRONES, 'Training Drone', 46, 48, 'Drone_One'),
  unit(DRONES, 'Training Drone', 48, 46, 'Drone_Two'),
  unit(DRONES, 'Training Drone', 48, 48, 'Drone_Three'),
  unit(DRONES, 'Training Drone', 46, 46, 'Drone_Four'),
];

export default mission({
  n: 4,
  id: '04-call-to-arms',
  name: 'Call to Arms',
  description: 'Build a force, gather it, and take a drone outpost.',
  briefing: {
    title: 'Call to Arms',
    story: ["The drones have a small outpost to the south east. It won't stay small."],
    objectives: ['Build a force', 'Destroy the drone outpost'],
    tips: ['If your headquarters is lost, so is the mission.'],
  },
  matter: 800,
  terrain: terrain(W, H, rock),
  features: [
    { kind: 'shack', x: 25, y: 14 },
    { kind: 'tank', x: 14, y: 25 },
    { kind: 'ruin', x: 27, y: 24 },
    { kind: 'shack', x: 24, y: 29 },
    { kind: 'hall', x: 37, y: 28 },
    { kind: 'tank', x: 34, y: 37 },
    { kind: 'ruin', x: 48, y: 36 },
    { kind: 'shack', x: 36, y: 49 },
    { kind: 'hall', x: 49, y: 47 },
    { kind: 'tank', x: 36, y: 14 },
    { kind: 'ruin', x: 14, y: 28 },
  ],
  objects: [
    // The base, linked: the pylon at (12,12) carries power to the muster ground's pads.
    unit(YOU, 'HQ', 6, 6, 'HQ'),
    unit(YOU, 'Charging Pad', 9, 8),
    unit(YOU, 'Solar Array', 6, 10),
    unit(YOU, 'Solar Array', 9, 10),
    unit(YOU, 'Wind Turbine', 4, 6),
    unit(YOU, 'Small Energy Storage', 3, 8, undefined, { energy: 70 }),
    unit(YOU, 'Resource Silo', 3, 10),
    unit(YOU, 'Power Pylon', 12, 12),
    unit(YOU, 'Charging Pad', 18, 12),
    unit(YOU, 'Charging Pad', 18, 15),
    unit(YOU, 'Harvester', 11, 7, 'Harvester_One'),
    unit(YOU, 'Harvester', 12, 7),
    unit(YOU, 'Harvester', 13, 7),
    hero(YOU, 'Builder', 11, 10, 'Tully'),
    field(15, 9, 3000),
    field(16, 9, 3000),
    field(16, 10, 3000),
    field(5, 17, 3000),
    field(6, 17, 3000),
    field(6, 18, 3000),
    ...OUTPOST,
  ],
  classes: [{ name: 'Training Drone', parts: ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light'], program: FIGHTER_PROGRAM, owners: [DRONES], playerMay: false, required: false, lock: 'both' }],
  starters: ['HQ', 'Harvester', 'Builder', 'Resource Silo', 'Power Pylon', 'Wind Turbine', 'Solar Array', 'Steam Plant', 'Small Energy Storage', 'Charging Pad', 'Light Factory', 'Scout', 'Vehicle Factory', 'Tank'],
  climate: { skies: ['dry'], startTime: 20, windMin: 45, windMax: 65 },
  regions: [
    { name: 'Muster', x: 19, y: 11, w: 8, h: 8 },
    { name: 'Choke', x: 26, y: 26, w: 9, h: 9 },
    { name: 'Drone_Outpost', x: 38, y: 38, w: 13, h: 13 },
  ],
  markers: [
    { name: 'Muster', x: 22, y: 14 },
    { name: 'Choke', x: 30, y: 30 },
    { name: 'Drone_Outpost', x: 44, y: 44 },
    { name: 'Home', x: 11, y: 11 },
  ],
  objectives: {
    factory: 'Build a Light Factory',
    muster: 'Gather six Scouts at the muster ground',
    attack: 'Stop the attack',
    vehicle: 'Build a Vehicle Factory',
    tanks: 'Build two Tanks',
    outpost: 'Destroy the drone outpost',
  },
  lines: {
    welcome: say('marlow', 'brisk', "The drones have dug in to the south east. We're going to dig them out."),
    factory: say('marlow', 'dry', "First, a factory. Have Tully build a Light Factory near your other buildings, so it has power.", 'Select Tully, open Production, pick Light Factory, then click the ground'),
    tully_flat: say('tully', 'gentle', 'Somewhere flat, please.'),
    factory_hint: label('Select a Builder, choose Light Factory, and place it near your other buildings so it has power.'),
    tully_factory: say('tully', 'warm', 'There. Still smells of paint.'),
    rally: say('marlow', 'dry', "Tell the factory where to send its Scouts. Select it, then set its rally point on the outlined ground.", 'Select the factory, then right-click the outlined ground'),
    muster: say('marlow', 'brisk', "Now order six Scouts from it, and they'll gather there by themselves.", 'Click Scout six times, or hold [key fillQueue] and click once to fill the queue'),
    muster_hint: label('Scouts waiting at the factory? Select them and right-click the outlined ground.'),
    group: say('marlow', 'plain', 'Now make them a group. Select all six and give them a number, to call them from anywhere.', 'Select them, hold [key groupAssign] and press 1. Press 1 to pick them again'),
    contacts: say('control', 'level', "Commander, this is Control. We're tracking contacts on the road. It's a small group, heading your way."),
    first_fight: say('marlow', 'brisk', "That's your Scouts' first fight."),
    defend: say('marlow', 'brisk', 'Select them, and using the attack action, select down the road to meet the drones, weapons hot.', 'Select your Scouts, press [key orderAttack], then click the drones on the road'),
    seven_scheduled: say('seven', 'machine', 'This is a scheduled attack. Please do not be alarmed.'),
    attack_hint: label('Select your Scouts, press [key orderAttack], then click the drones on the road.'),
    seven_early: say('seven', 'machine', 'The scheduled attack has concluded early.'),
    tanks: say('marlow', 'plain', "Next, Tanks. They outrange turrets. Have Tully build a Vehicle Factory, then order two Tanks from it.", 'Select Tully, open Production, then pick Vehicle Factory'),
    tanks_hint: label('Build a Vehicle Factory near your other buildings, then queue two Tanks in it.'),
    grist_turrets: say('grist', 'weary', "They've got turrets. Course they do."),
    shells_hint: label('Tanks fire shells made of matter. They refill at a silo by themselves.'),
    grist_two: say('grist', 'weary', 'Two of us. Luxury.'),
    assault: say('marlow', 'brisk', 'Time to finish this. Charge up, select your Tanks and Scouts, and attack-move into the outpost.', 'Hover over Units, click Tank, then hold [key addSelect] and click Scout. Attack: [key orderAttack]'),
    assault_eyes: say('marlow', 'dry', 'Tanks shoot further than they see. Keep the Scouts in front.'),
    assault_hint: label('Select Tanks and Scouts, press [key orderAttack], then click inside the outlined outpost.'),
    early: say('marlow', 'dry', 'Early. Bold. Carry on, then, and destroy every turret and drone in there.'),
    seven_outpost: say('seven', 'machine', 'Outpost lost. It has been removed from the inventory.'),
    grist_done: say('grist', 'weary', 'Told you. Turrets.'),
    done_well: say('marlow', 'warm', "You brought most of them home. That's the part I look at."),
    done_hard: say('marlow', 'plain', "You won. Now count who came back, and we'll work on that."),
    hq_lost: say('control', 'level', "Control to all units. Headquarters is lost. We're calling off the mission."),
    lost: say('marlow', 'warm', 'It happens. It happened to me. Go again.'),
  },
  script: `// Call to Arms. step: 1 factory, 2 muster, 3 skirmish, 4 tanks, 5 assault, 9 over.
// The skirmish (sent: 0 not yet, 1 on the road, 2 beaten) runs beside the steps. Going for the outpost early skips to step 5.
let step = 1;
let sent = 0;
let tanks = 0;
let force = 0;
let ring = 0;
let groups = 0;
let hit = 0;
let standing = 0;
let broken = 0;

on(Start, () => {
  objective(O_FACTORY, SHOWN);
  comms(S_WELCOME, BOTTOM);
  comms(S_FACTORY, BOTTOM);
  comms(S_TULLY_FLAT, BOTTOM);
  after(450, 1);
  after(3000, 2);
});

// The factory, the muster and the assault, from the state of the world twice a second.
on(Every, { ticks: 5 }, () => {
  if (step === 1 && count(F_YOU, C_LIGHT_FACTORY, ANY) > 0) {
    step = 2;
    objective(O_FACTORY, DONE);
    objective(O_MUSTER, SHOWN);
    highlight(R_MUSTER);
    if (alive(U_TULLY)) {
      comms(S_TULLY_FACTORY, BOTTOM);
    }
    comms(S_RALLY, BOTTOM);
    comms(S_MUSTER, BOTTOM);
    after(600, 3);
  }
  if (step === 2 && count(F_YOU, C_SCOUT, R_MUSTER) >= 6) {
    step = 3;
    clearOverlay(ANY);
    objective(O_MUSTER, DONE);
    const g = point(UI_GROUPS);
    groups = g;
    comms(S_GROUP, BOTTOM);
    if (sent === 0) {
      after(150, 2);
    }
    if (sent === 2) {
      after(30, 4);
    }
  }
  if (sent === 1 && step < 9 && groupSize(1) === 0) {
    sent = 2;
    clearPoi(ANY);
    // Drones that only ran down were not stopped by anybody, so that earns no tick.
    if (hit === 1) {
      objective(O_ATTACK, DONE);
    } else {
      objective(O_ATTACK, HIDDEN);
    }
    if (step === 3) {
      step = 4;
      clearOverlay(ANY);
      objective(O_VEHICLE, SHOWN);
      objective(O_TANKS, SHOWN);
      comms(S_SEVEN_EARLY, BOTTOM);
      comms(S_TANKS, BOTTOM);
      after(600, 5);
    } else {
      if (step < 3) {
        comms(S_SEVEN_EARLY, BOTTOM);
      }
      if (step === 5) {
        poi(MK_DRONE_OUTPOST);
      }
    }
  }
  if (step === 4 && count(F_YOU, C_VEHICLE_FACTORY, ANY) > 0) {
    objective(O_VEHICLE, DONE);
  }
  if (step > 1 && step < 9 && tanks === 0 && count(F_YOU, C_TANK, ANY) >= 1) {
    tanks = 1;
    if (step < 5) {
      comms(S_GRIST_TURRETS, BOTTOM);
      hint(S_SHELLS_HINT);
    }
  }
  if (tanks === 1 && step < 5 && count(F_YOU, C_TANK, ANY) >= 2) {
    tanks = 2;
    comms(S_GRIST_TWO, BOTTOM);
  }
  if (step === 4 && count(F_YOU, C_TANK, ANY) >= 2) {
    step = 5;
    clearOverlay(ANY);
    // The HQ can build Tanks too (slowly): a factory never built is not ticked off.
    if (count(F_YOU, C_VEHICLE_FACTORY, ANY) === 0) {
      objective(O_VEHICLE, HIDDEN);
    }
    objective(O_TANKS, DONE);
    objective(O_OUTPOST, SHOWN);
    highlight(R_DRONE_OUTPOST);
    poi(MK_DRONE_OUTPOST);
    const u = point(UI_UNITS);
    ring = u;
    comms(S_ASSAULT, BOTTOM);
    comms(S_ASSAULT_EYES, BOTTOM);
    after(600, 6);
  }
  // Going for the outpost: three fighters inside it, or something of it destroyed.
  if (step < 9 && force === 0) {
    const scouts = count(F_YOU, C_SCOUT, R_DRONE_OUTPOST);
    const heavy = count(F_YOU, C_TANK, R_DRONE_OUTPOST);
    const turrets = count(F_TRAINING_DRONES, C_LASER_TURRET, ANY);
    const guards = count(F_TRAINING_DRONES, C_TRAINING_DRONE, R_DRONE_OUTPOST);
    broken = 0;
    if (turrets < 2 || guards < 4) {
      broken = 1;
    }
    if (scouts + heavy >= 3 || broken === 1) {
      const all = count(F_YOU, C_SCOUT, ANY);
      const allTanks = count(F_YOU, C_TANK, ANY);
      force = all + allTanks;
      if (force < 1) {
        force = 1;
      }
      if (step < 5) {
        step = 5;
        clearOverlay(ANY);
        objective(O_FACTORY, HIDDEN);
        objective(O_MUSTER, HIDDEN);
        objective(O_VEHICLE, HIDDEN);
        objective(O_TANKS, HIDDEN);
        if (sent !== 1) {
          objective(O_ATTACK, HIDDEN);
        }
        objective(O_OUTPOST, SHOWN);
        highlight(R_DRONE_OUTPOST);
        comms(S_EARLY, BOTTOM);
        after(600, 6);
      }
    }
  }
  // Its guns and its own drones (not the two sent up the road). The turbine and the pad left over can do nobody any harm.
  const guns = count(F_TRAINING_DRONES, C_LASER_TURRET, ANY);
  const drones = count(F_TRAINING_DRONES, C_TRAINING_DRONE, ANY);
  const road = groupSize(1);
  standing = 0;
  if (guns > 0 || drones > road) {
    standing = 1;
  }
  if (step < 9 && standing === 0) {
    step = 9;
    clearOverlay(ANY);
    clearPoi(ANY);
    if (sent === 1) {
      objective(O_ATTACK, HIDDEN);
    }
    objective(O_OUTPOST, DONE);
    const left = count(F_YOU, C_SCOUT, ANY);
    const leftTanks = count(F_YOU, C_TANK, ANY);
    comms(S_SEVEN_OUTPOST, CRITICAL);
    if (leftTanks > 0) {
      comms(S_GRIST_DONE, CRITICAL);
    }
    if ((left + leftTanks) * 2 >= force) {
      commsWait(S_DONE_WELL, CRITICAL);
    } else {
      commsWait(S_DONE_HARD, CRITICAL);
    }
    win();
  }
});

// The skirmish: 15 seconds after the muster, or after five minutes whatever has happened.
on(Timer, { ids: [2] }, () => {
  if (sent === 0 && step < 5) {
    sent = 1;
    spawn(C_TRAINING_DRONE, F_TRAINING_DRONES, MK_CHOKE, 2, 1);
    orderGroup(1, ATTACK, MK_HOME);
    sound(SND_ALARM);
    poi(MK_CHOKE);
    objective(O_ATTACK, SHOWN);
    comms(S_CONTACTS, CRITICAL);
    if (count(F_YOU, C_SCOUT, ANY) > 0) {
      comms(S_FIRST_FIGHT, BOTTOM);
      comms(S_DEFEND, BOTTOM);
    }
    comms(S_SEVEN_SCHEDULED, BOTTOM);
    after(400, 7);
  }
});

// The drones keep their road: an idle drone is sent on again.
on(Every, { ticks: 100 }, () => {
  if (sent === 1) {
    orderGroup(1, ATTACK, MK_HOME);
  }
  setEnergy(U_DRONE_ONE, 100);
  setEnergy(U_DRONE_TWO, 100);
  setEnergy(U_DRONE_THREE, 100);
  setEnergy(U_DRONE_FOUR, 100);
});

// The muster was beaten to it: the skirmish was over before the step it ends.
on(Timer, { ids: [4] }, () => {
  if (step === 3 && sent === 2) {
    step = 4;
    clearOverlay(ANY);
    objective(O_VEHICLE, SHOWN);
    objective(O_TANKS, SHOWN);
    comms(S_TANKS, BOTTOM);
    after(600, 5);
  }
});

on(Damaged, { class: C_TRAINING_DRONE }, () => {
  if (sent === 1) {
    hit = 1;
  }
});

on(Interface, { action: ACT_SAVE_GROUP }, () => {
  if (groups > 0) {
    clearOverlay(groups);
    groups = 0;
  }
});

on(Interface, { action: ACT_PICK_CLASS }, () => {
  if (step === 5 && ring > 0) {
    clearOverlay(ring);
    ring = 0;
  }
});

on(Timer, { ids: [1] }, () => {
  if (step === 1) {
    hint(S_FACTORY_HINT);
    after(450, 1);
  }
});

on(Timer, { ids: [3] }, () => {
  if (step === 2) {
    hint(S_MUSTER_HINT);
    after(600, 3);
  }
});

on(Timer, { ids: [7] }, () => {
  if (sent === 1 && step < 9) {
    hint(S_ATTACK_HINT);
    after(400, 7);
  }
});

on(Timer, { ids: [5] }, () => {
  if (step === 4) {
    hint(S_TANKS_HINT);
    after(600, 5);
  }
});

on(Timer, { ids: [6] }, () => {
  if (step === 5) {
    // After an early start the Tank lesson was dropped, so say how to get one.
    if (count(F_YOU, C_TANK, ANY) === 0 && count(F_YOU, C_SCOUT, ANY) < 6) {
      hint(S_TANKS_HINT);
    } else {
      hint(S_ASSAULT_HINT);
    }
    after(600, 6);
  }
});

// By a look rather than the Destroyed event: a headquarters its owner demolishes raises no death.
on(Every, { ticks: 5 }, () => {
  if (step < 9 && alive(U_HQ) === 0) {
    step = 9;
    clearOverlay(ANY);
    clearPoi(ANY);
    comms(S_HQ_LOST, CRITICAL);
    commsWait(S_LOST, CRITICAL);
    lose();
  }
});
`,
});
