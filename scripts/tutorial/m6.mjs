// Mission 6, Hold the Line: defend a place with powered turrets, repair and flak. TUTORIAL_CAMPAIGN.md section 6.
import { programFromText } from '../../packages/engine/src/index.ts';
import { DRONES, hero, label, mission, rough, say, terrain, unit, field, YOU } from './lib.mjs';

/** The Gauntlet's hand-drawn ground (a wall across the middle with three narrow gaps, a ridge in the north). */
const GAUNTLET = [
  ...Array(10).fill('000000000000000000000000000000000000000000000000'),
  '000000000000000000002222222200000000000000000000',
  '000000000000000000003333333300000000000000000000',
  '000000000000000000002222222200000000000000000000',
  ...Array(9).fill('000000000000000000000000000000000000000000000000'),
  '000000111110011111111110011111111110011111000000',
  '000000333330033333333330033333333330033333000000',
  '000000333330033333333330033333333330033333000000',
  '000000111110011111111110011111111110011111000000',
  ...Array(22).fill('000000000000000000000000000000000000000000000000'),
];

const W = 48;
const H = 48;
/** The Gauntlet with the west and east gaps and both ends of the wall closed, ragged edges, and the middle gap (columns 23 and 24) left open. */
const rock = (x, y) => {
  const base = GAUNTLET[y][x];
  const edge = Math.min(x, y, W - 1 - x, H - 1 - y);
  if (edge === 0) return '3';
  if (edge === 1 && rough(x, y) < 0.45) return '2';
  const mouth = x === 23 || x === 24;
  if (y >= 22 && y <= 25 && !mouth) return y === 22 || y === 25 ? (base === '0' ? '2' : base) : '3';
  // A broken fringe along the wall, kept well clear of the gaps at columns 23, 24 and 35, 36.
  if ((y === 21 || y === 26) && !(x >= 20 && x <= 27) && !(x >= 32 && x <= 39) && rough(x, y, 3) < 0.4) return '1';
  if (y >= 9 && y <= 13 && (x === 19 || x === 28) && rough(x, y, 4) < 0.5) return '1';
  return base;
};

const FIELDS = [[15, 12], [17, 13], [16, 15], [17, 11], [15, 14], [18, 15]];

export default mission({
  n: 6,
  id: '06-hold-the-line',
  name: 'Hold the Line',
  description: 'Defend the ridge beacon with turrets, repairs and flak.',
  briefing: {
    title: 'Hold the Line',
    story: ['The ridge beacon guides every pod on this range. The drones want it gone.'],
    objectives: ['Protect the beacon', 'Hold the gap'],
    tips: ['Turrets need power: build them within reach of a pylon.'],
  },
  terrain: terrain(W, H, rock),
  features: [
    { kind: 'hall', x: 28, y: 16 },
        { kind: 'ruin', x: 6, y: 5 },
    { kind: 'shack', x: 12, y: 6 },
    { kind: 'tank', x: 24, y: 36 },
    { kind: 'shack', x: 25, y: 38 },
    { kind: 'shack', x: 23, y: 37 },
    { kind: 'ruin', x: 9, y: 33 },
    { kind: 'hall', x: 40, y: 39 },
    { kind: 'vent', x: 4, y: 8 },
    { kind: 'vent', x: 28, y: 44 },
  ],
  matter: 1200,
  objects: [
    ...FIELDS.map(([x, y]) => field(x, y, 3000)),
    unit(YOU, 'HQ', 8, 15, 'HQ'),
    unit(YOU, 'Wind Turbine', 7, 15),
    unit(YOU, 'Wind Turbine', 7, 16),
    unit(YOU, 'Small Energy Storage', 7, 17),
    unit(YOU, 'Solar Array', 8, 18),
    unit(YOU, 'Solar Array', 10, 18),
    unit(YOU, 'Charging Pad', 11, 17),
    unit(YOU, 'Light Factory', 11, 15),
    unit(YOU, 'Power Pylon', 12, 19),
    unit(YOU, 'Power Pylon', 18, 18),
    unit(YOU, 'Power Pylon', 24, 14, 'Ridge_Beacon'),
    unit(YOU, 'Harvester', 13, 17),
    unit(YOU, 'Harvester', 13, 18),
    unit(YOU, 'Harvester', 13, 19),
    unit(YOU, 'Harvester', 13, 20),
    hero(YOU, 'Builder', 14, 19, 'Tully'),
    hero(YOU, 'Tank', 24, 17, 'Grist'),
  ],
  classes: [{
    name: 'Training Drone',
    parts: ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light'],
    // Stored form, as every level class is; an attack-move order needs no more than this.
    program: programFromText('Training Drone', "use(TakeOrders, { types: [MOVE, STOP, CHARGE], urgent: REPLACE });\nuse(EngageEnemies, { watch: [ENEMY], interval: 5, holdFireKey: 'F' });\n"),
    owners: [DRONES],
    playerMay: false,
    required: false,
    lock: 'both',
  }],
  starters: [
    'HQ', 'Harvester', 'Builder', 'Resource Silo', 'Power Pylon', 'Wind Turbine', 'Solar Array', 'Steam Plant', 'Small Energy Storage',
    'Charging Pad', 'Light Factory', 'Scout', 'Vehicle Factory', 'Tank', 'Pathfinder', 'Radar Tower', 'Spotlight Tower', 'Mortar Truck',
    'Laser Turret', 'Flak Turret', 'Repair Drone', 'Construction Tower',
  ],
  regions: [
    { name: 'Mid_Gap', x: 20, y: 16, w: 9, h: 9 },
    { name: 'East_Gap', x: 33, y: 21, w: 6, h: 6 },
  ],
  markers: [
    { name: 'Beacon', x: 24, y: 14 },
    { name: 'Drone_Gate', x: 36, y: 33 },
    { name: 'East_Wall', x: 35, y: 23 },
    { name: 'Gap', x: 24, y: 19 },
  ],
  objectives: {
    turrets: 'Build two Laser Turrets in the gap',
    protect: 'Protect the beacon',
    repair: 'Build a Repair Drone',
    flak: 'Build a Flak Turret near the gap',
  },
  lines: {
    welcome: say('marlow', 'brisk', 'That beacon guides every pod on this range. The drones want it gone.'),
    tully_beacon: say('tully', 'concerned', 'I built that beacon.'),
    turrets: say('marlow', 'brisk', 'Everything has to come through that gap. Have Tully build two Laser Turrets there, near a pylon.', 'Click Tully, your Builder. Open Defence, choose Laser Turret, then click inside the outline. A gap in the Energy bar means one is not linked'),
    turrets_hint: label('Turrets need power. Build them near a pylon, inside the outline.'),
    tully_turrets: say('tully', 'gentle', 'Linked, level and humming. An unlinked turret is a statue.'),
    wave_one: say('control', 'level', "Commander, this is Control. We're tracking contacts, and they're heading for the gap."),
    protect: say('marlow', 'brisk', 'Here they come. Keep that beacon standing, and have Grist hold the gap.', 'Click Grist, the Tank, then right-click the gap'),
    grist_polite: say('grist', 'weary', 'That was them being polite.'),
    tully_dent: say('tully', 'gentle', "They've dented it. I only finished that this morning."),
    repair: say('marlow', 'plain', "Let's patch things up. A Repair Drone mends what's damaged by itself. Order one from the HQ.", 'Click your headquarters, open Build Units, then click Repair Drone'),
    repair_hint: label('Click your headquarters, open Build Units and choose Repair Drone.'),
    tully_drone: say('tully', 'gentle', 'Oh, I like this one.'),
    wave_two: say('control', 'level', "Control here. More contacts on the scope, Commander. This group's larger."),
    seven_attendance: say('seven', 'machine', 'Attendance has improved.'),
    seven_declined: say('seven', 'machine', 'Attendance has declined.'),
    grist_rockets: say('grist', 'weary', "Rocket Trucks next. They'll sit back and shell us."),
    rockets: say('control', 'level', "Be advised, Commander. We've sighted Rocket Trucks, and they have long range."),
    flak: say('marlow', 'brisk', 'Then we shoot the rockets down. Have Tully build a Flak Turret near the gap.', 'Click Tully, your Builder. Open Defence, choose Flak Turret, then click inside the outline'),
    flak_hint: label('Select Tully, choose Flak Turret and place it inside the outline.'),
    grist_flak: say('grist', 'weary', "That'll do it."),
    wave_three: say('control', 'urgent', "Commander, explosion at the east wall! They've opened a second way in."),
    interesting: say('marlow', 'dry', "Now it's interesting. Watch both gaps, and keep everything you've got close to the beacon."),
    beacon_hit: say('control', 'level', 'Commander, your beacon is under fire.'),
    seven_noted: say('seven', 'machine', 'The beacon remains. This is noted with disappointment.'),
    tully_done: say('tully', 'gentle', 'Not a scratch on it. Well... only a few scratches.'),
    done: say('marlow', 'warm', 'Nobody remembers the ones who hold. I do.'),
    beacon_lost: say('control', 'level', "Control to all units. The beacon is gone. We're calling off the mission."),
    tully_lost: say('tully', 'gentle', "I'll build another one."),
    hq_lost: say('control', 'level', "Control to all units. Headquarters is lost. We're calling off the mission."),
    lost: say('marlow', 'plain', 'You watched the gap and lost the house. Next time, watch both.'),
  },
  // step: 1 turrets, 2 first wave, 3 repair, 4 second wave, 5 flak, 6 third wave, 7 over.
  // Timers: 1 turrets hint, 2 wave one, 3 repair hint, 4 wave two, 5 flak hint, 6 wave three.
  script: `// Hold the Line.
let step = 1;
let sent1 = 0;
let sent2 = 0;
let sent3 = 0;
let dented = 0;
let hit = 0;
let alone = 0;

on(Start, () => {
  objective(O_TURRETS, SHOWN);
  arrow(U_RIDGE_BEACON);
  highlight(R_MID_GAP);
  point(UI_ENERGY);
  comms(S_WELCOME, BOTTOM);
  if (alive(U_TULLY)) {
    comms(S_TULLY_BEACON, BOTTOM);
  }
  comms(S_TURRETS, BOTTOM);
  after(450, 1);
  after(2400, 2);
});

on(Every, { ticks: 10 }, () => {
  // The two losses are looked for here rather than with Destroyed, which a demolished building does not raise.
  if (step !== 7 && !alive(U_RIDGE_BEACON)) {
    step = 7;
    clearOverlay(ANY);
    objective(O_PROTECT, FAILED);
    if (alive(U_TULLY)) {
      comms(S_BEACON_LOST, CRITICAL);
      commsWait(S_TULLY_LOST, CRITICAL);
    } else {
      commsWait(S_BEACON_LOST, CRITICAL);
    }
    lose();
  } else if (step !== 7 && !alive(U_HQ)) {
    step = 7;
    clearOverlay(ANY);
    objective(O_PROTECT, FAILED);
    comms(S_HQ_LOST, CRITICAL);
    commsWait(S_LOST, CRITICAL);
    lose();
  } else if (step !== 7 && sent3 === 1 && groupSize(3) === 0 && groupSize(4) === 0) {
    step = 7;
    clearOverlay(ANY);
    objective(O_PROTECT, DONE);
    if (objectiveState(O_TURRETS) === SHOWN) {
      objective(O_TURRETS, HIDDEN);
    }
    if (objectiveState(O_REPAIR) === SHOWN) {
      objective(O_REPAIR, HIDDEN);
    }
    if (objectiveState(O_FLAK) === SHOWN) {
      objective(O_FLAK, HIDDEN);
    }
    comms(S_SEVEN_NOTED, CRITICAL);
    if (alive(U_TULLY)) {
      comms(S_TULLY_DONE, CRITICAL);
    }
    commsWait(S_DONE, CRITICAL);
    win();
  } else if (step !== 7 && objectiveState(O_TURRETS) === SHOWN && count(F_YOU, C_LASER_TURRET, R_MID_GAP) >= 2) {
    // Also counts if the first wave has already come: the objective is never taken away.
    if (step === 1) {
      step = 2;
      clearOverlay(ANY);
    }
    objective(O_TURRETS, DONE);
    if (alive(U_TULLY)) {
      comms(S_TULLY_TURRETS, BOTTOM);
    }
    if (sent1 === 0) {
      after(200, 2);
    }
  } else if (step !== 7 && sent1 === 1 && objectiveState(O_REPAIR) === HIDDEN && groupSize(1) === 0) {
    step = 3;
    clearOverlay(ANY);
    objective(O_REPAIR, SHOWN);
    if (alive(U_GRIST)) {
      comms(S_GRIST_POLITE, BOTTOM);
    }
    if (count(F_YOU, C_REPAIR_DRONE, ANY) > 0) {
      objective(O_REPAIR, DONE);
      if (alive(U_TULLY)) {
        comms(S_TULLY_DRONE, BOTTOM);
      }
      after(200, 4);
    } else {
      if (dented === 1 && alive(U_TULLY)) {
        comms(S_TULLY_DENT, BOTTOM);
        point(UI_MODULES);
      }
      comms(S_REPAIR, BOTTOM);
      after(450, 3);
      after(1200, 4);
    }
  } else if (step !== 7 && sent2 === 1 && objectiveState(O_FLAK) === HIDDEN && groupSize(2) === 0) {
    step = 5;
    clearOverlay(ANY);
    objective(O_FLAK, SHOWN);
    highlight(R_MID_GAP);
    comms(S_SEVEN_DECLINED, BOTTOM);
    if (alive(U_GRIST)) {
      comms(S_GRIST_ROCKETS, BOTTOM);
    } else {
      comms(S_ROCKETS, BOTTOM);
    }
    if (count(F_YOU, C_FLAK_TURRET, R_MID_GAP) > 0) {
      objective(O_FLAK, DONE);
      clearOverlay(ANY);
      if (alive(U_GRIST)) {
        comms(S_GRIST_FLAK, BOTTOM);
      }
      after(300, 6);
    } else {
      comms(S_FLAK, BOTTOM);
      after(450, 5);
      after(1800, 6);
    }
  } else if (step !== 7 && objectiveState(O_REPAIR) === SHOWN && count(F_YOU, C_REPAIR_DRONE, ANY) > 0) {
    if (step === 3) {
      clearOverlay(ANY);
    }
    objective(O_REPAIR, DONE);
    if (alive(U_TULLY)) {
      comms(S_TULLY_DRONE, BOTTOM);
    }
    if (sent2 === 0) {
      after(200, 4);
    }
  } else if (step !== 7 && objectiveState(O_FLAK) === SHOWN && count(F_YOU, C_FLAK_TURRET, R_MID_GAP) > 0) {
    clearOverlay(ANY);
    objective(O_FLAK, DONE);
    if (alive(U_GRIST)) {
      comms(S_GRIST_FLAK, BOTTOM);
    }
    if (sent3 === 0) {
      after(300, 6);
    }
  }
});

on(Timer, { ids: [2] }, () => {
  if (step !== 7 && sent1 === 0) {
    sent1 = 1;
    if (step === 1) {
      step = 2;
    }
    const n = spawn(C_TRAINING_DRONE, F_TRAINING_DRONES, MK_DRONE_GATE, 4, 1);
    const o = orderGroup(1, ATTACK, MK_BEACON);
    objective(O_PROTECT, SHOWN);
    point(UI_ALERTS);
    sound(SND_ALARM);
    comms(S_WAVE_ONE, CRITICAL);
    comms(S_PROTECT, BOTTOM);
  }
});

on(Timer, { ids: [4] }, () => {
  if (step !== 7 && sent2 === 0 && sent1 === 1 && groupSize(1) === 0) {
    sent2 = 1;
    step = 4;
    clearOverlay(ANY);
    const n = spawn(C_TRAINING_DRONE, F_TRAINING_DRONES, MK_DRONE_GATE, 7, 2);
    const o = orderGroup(2, ATTACK, MK_BEACON);
    sound(SND_ALARM);
    comms(S_WAVE_TWO, CRITICAL);
    comms(S_SEVEN_ATTENDANCE, BOTTOM);
  }
});

on(Timer, { ids: [6] }, () => {
  if (step !== 7 && sent3 === 0 && sent2 === 1 && groupSize(2) === 0) {
    sent3 = 1;
    step = 6;
    clearOverlay(ANY);
    const t = terrain(MK_EAST_WALL, 2, 0);
    effect(FX_EXPLOSION, MK_EAST_WALL);
    sound(SND_RUMBLE);
    highlight(R_EAST_GAP);
    const n = spawn(C_TRAINING_DRONE, F_TRAINING_DRONES, MK_DRONE_GATE, 4, 3);
    const m = spawn(C_ROCKET_TRUCK, F_TRAINING_DRONES, MK_DRONE_GATE, 2, 4);
    const o = orderGroup(3, ATTACK, MK_BEACON);
    const p = orderGroup(4, ATTACK, MK_BEACON);
    comms(S_WAVE_THREE, CRITICAL);
    comms(S_INTERESTING, BOTTOM);
  }
});

on(Every, { ticks: 100 }, () => {
  if (step !== 7) {
    const a = orderGroup(1, ATTACK, MK_BEACON);
    const b = orderGroup(2, ATTACK, MK_BEACON);
    const c = orderGroup(3, ATTACK, MK_BEACON);
    // With their drones gone the trucks come forward into range; after a minute and a half they pull out, so the wave
    // cannot sit there for ever with no rockets left.
    if (sent3 === 1 && groupSize(3) === 0) {
      alone = alone + 1;
      const d = orderGroup(4, MOVE, MK_GAP);
      if (alone > 8) {
        const gone = removeGroup(4);
      }
    } else {
      const d = orderGroup(4, ATTACK, MK_BEACON);
    }
  }
});

on(Damaged, { unit: U_RIDGE_BEACON }, () => {
  if (step !== 7 && hit === 0 && alive(U_RIDGE_BEACON)) {
    hit = 1;
    comms(S_BEACON_HIT, CRITICAL);
  }
});

on(Damaged, { faction: F_YOU, class: C_LASER_TURRET }, () => {
  dented = 1;
});

on(Timer, { ids: [1] }, () => {
  if (step === 1) {
    hint(S_TURRETS_HINT);
    after(450, 1);
  }
});

on(Timer, { ids: [3] }, () => {
  if (step === 3 && objectiveState(O_REPAIR) === SHOWN) {
    hint(S_REPAIR_HINT);
    after(450, 3);
  }
});

on(Timer, { ids: [5] }, () => {
  if (step === 5 && objectiveState(O_FLAK) === SHOWN) {
    hint(S_FLAK_HINT);
    after(450, 5);
  }
});
`,
});
