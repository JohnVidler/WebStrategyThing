// Rebuilds the rest of the Tutorial campaign as authored levels (EDITOR_PLAN.md section 7, "Gaps found"):
//   campaigns/tutorial/maps/02-making-a-stand.json   scripted waves, optional objective, a branch to the bonus level
//   campaigns/tutorial/maps/02a-relay-run.json       a new bonus level (reach-region victory, a time limit as the defeat)
//   campaigns/tutorial/maps/03-the-gauntlet.json     a beacon to protect (destroy-named defeat), funnel objectives
//   campaigns/tutorial/campaign.json                 lists the bonus level between 02 and 03
// Run from the repo root with `npx tsx scripts/build-tutorial-levels.mjs` (01-first-steps.json has its own script,
// build-first-steps.mjs). Each level keeps its terrain, scenery, fields, wanderers and briefing, and the file is
// written with the engine's own serialiser, so running this again gives identical files.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { FIGHTER_PROGRAM, parseLevel, serialiseLevel, writeMissionScript } from '../packages/engine/src/index.ts';

const dir = resolve('campaigns/tutorial');
const DRONES = 2;
const DRONE_COLOUR = 0xff6b5b;
const YOU = { slot: 1, name: 'You', colour: 0x4ea7ff, kind: 'player', team: 0, matter: 0 };

async function read(id) {
  const parsed = parseLevel(JSON.parse(await readFile(resolve(dir, 'maps', `${id}.json`), 'utf8')));
  if (!parsed.doc) throw new Error(`cannot read ${id}: ${parsed.errors.join('; ')}`);
  return parsed.doc;
}

async function write(id, doc) {
  // Round-trip so the written file is exactly what the parser would give back.
  const text = serialiseLevel(doc);
  const check = parseLevel(JSON.parse(text));
  if (!check.doc || check.errors.length || check.warnings.length) throw new Error(`${id} is not clean: ${[...check.errors, ...check.warnings].join('; ')}`);
  if (serialiseLevel(check.doc) !== text) throw new Error(`${id} is not canonical`);
  await writeFile(resolve(dir, 'maps', `${id}.json`), text);
  console.log(`wrote ${id} (${doc.objects.length} objects)`);
}

const unit = (owner, cls, x, y, name, hp = 100, energy = 100) => ({ type: 'unit', owner, class: cls, x, y, hp, energy, ...(name ? { name } : {}) });
const field = (x, y) => ({ type: 'field', x, y, amount: 3000 });
const named = (objects, cls, x, y, name) => {
  const o = objects.find((q) => q.type === 'unit' && q.class === cls && q.x === x && q.y === y);
  if (!o) throw new Error(`no ${cls} at ${x},${y}`);
  o.name = name;
};
const triggers = (script, list, objectives) => writeMissionScript({ script, triggers: list.map(([name, once = true]) => ({ name, enabled: true, once })), objectives });
const strings = (speaker, lines) => Object.fromEntries(Object.entries(lines).map(([k, text]) => [k, { speaker, text }]));

/** The classes both fights share: a training drone for the range crew, built from the same parts as First Steps'. */
const droneClass = () => ({ name: 'Training Drone', parts: ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light'], program: FIGHTER_PROGRAM, owners: [DRONES], playerMay: false, required: false, lock: 'both' });
const droneFaction = (bot) => ({ slot: DRONES, name: 'Training Drones', colour: DRONE_COLOUR, kind: bot ? 'bot' : 'scripted', team: 0, matter: bot ? 300 : 0, start: { type: 'none' }, ...(bot ? { bot } : {}) });

// ---------------------------------------------------------------------------------------------------------------------
// 02 Making a Stand
// ---------------------------------------------------------------------------------------------------------------------
async function makingAStand() {
  const doc = await read('02-making-a-stand');
  const bot = doc.factions.find((f) => f.kind === 'bot')?.bot ?? { skill: 2, pace: 1, home: { x: 47, y: 47 } };
  doc.factions = [{ ...YOU, start: { type: 'drop', x: 6, y: 6 } }, droneFaction(bot)];
  named(doc.objects, 'HQ', 47, 47, 'Drone_HQ');
  named(doc.objects, 'Charging Pad', 38, 38, 'Forward_Pad');

  doc.regions = [
    { name: 'Home_Fields', x: 11, y: 9, w: 8, h: 8 },
    { name: 'Centre', x: 23, y: 23, w: 10, h: 10 },
    { name: 'Approach', x: 32, y: 32, w: 10, h: 10 },
    { name: 'Drone_Base', x: 41, y: 41, w: 13, h: 13 },
  ];
  doc.markers = [
    { name: 'Drop', x: 6, y: 6 },
    { name: 'Centre', x: 28, y: 28 },
    { name: 'Raid_Gate', x: 40, y: 36 },
  ];
  doc.paths = [];

  // The raiders are the range crew's own design (armoured: a plate on a medium chassis). The Bulwark is the same idea
  // for the player: a ready-made armoured fighter to build, and then to take apart in the Designer.
  const BODY = ['chassis.medium', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light', 'armor.plate'];
  doc.classes = [
    { name: 'Range Raider', parts: BODY, program: FIGHTER_PROGRAM, owners: [DRONES], playerMay: false, required: false, lock: 'both' },
    { name: 'Bulwark', parts: [...BODY, 'armor.plate'], program: FIGHTER_PROGRAM, owners: [1], playerMay: true, required: false, lock: 'none' },
  ];
  // This exercise teaches armour and the cannon: medium hulls, plates, cannons and batteries join the light kit.
  doc.limits = {
    chassis: ['chassis.light', 'chassis.medium'],
    modules: ['cpu.basic', 'motor.small', 'motor.large', 'sensor.short', 'gun.light', 'gun.cannon', 'armor.plate', 'cargo.bay', 'battery.cell', 'build.arm', 'repair.beam'],
  };
  doc.victory = { type: 'script' };
  doc.defeat = { type: 'eliminate' };
  doc.meta.briefing.objectives = [...doc.meta.briefing.objectives.filter((o) => !o.startsWith('Optional')), 'Optional: field five harvesters of your own'];

  doc.strings = strings('Instructor', {
    briefing: 'Second exercise, Commander. The rocks make good cover, and the centre fields are worth claiming. The range drones attack in waves: have something armoured ready.',
    warning: 'Scouts see raiders gathering south east of the centre. Armour plates are cheap: use them.',
    wave: 'Raiders are coming! They are heading straight for your headquarters.',
    wave2: 'A second wave, and it is bigger. Hold the line.',
    expanded: 'Five harvesters: that is a proper economy. The range crew has a bonus exercise waiting if you finish the job.',
    done: 'The range is silent. Good stand, Commander.',
    done_bonus: 'The range is silent, and with that economy you have earned the bonus exercise. Report to the relay course when you are ready.',
  });

  const script = `// Making a Stand: a grace period, two scripted waves on top of the computer's own, an optional economy goal that
// opens a bonus level, and a win once the drones have nothing left.
let expanded = 0;
let finished = 0;

on(Start, () => {
  next(L_03_THE_GAUNTLET);
  aiOff(F_TRAINING_DRONES);
});

on(Landed, { faction: F_YOU }, () => {
  comms(S_BRIEFING, BOTTOM);
  objective(O_HQ, SHOWN);
  objective(O_DESTROY, SHOWN);
  objective(O_EXPAND, SHOWN);
  poi(MK_CENTRE);
  after(1200, 1);
  after(1800, 2);
});

on(Timer, { ids: [1] }, () => {
  hint(S_WARNING);
  highlight(R_APPROACH);
  arrow(U_FORWARD_PAD);
  sound(SND_ALARM);
});

on(Timer, { ids: [2] }, () => {
  clearOverlay(ANY);
  aiOn(F_TRAINING_DRONES);
  spawn(C_RANGE_RAIDER, F_TRAINING_DRONES, MK_RAID_GATE, 3);
  aiAttack(F_TRAINING_DRONES, MK_DROP);
  comms(S_WAVE, BOTTOM);
  after(2400, 3);
});

on(Timer, { ids: [3] }, () => {
  spawn(C_RANGE_RAIDER, F_TRAINING_DRONES, MK_RAID_GATE, 4);
  aiAttack(F_TRAINING_DRONES, MK_DROP);
  comms(S_WAVE2, BOTTOM);
});

// Optional: five harvesters. It also changes where the campaign goes next (the bonus level instead of the Gauntlet).
on(Held, { faction: F_YOU, what: UNITS, class: C_HARVESTER, atLeast: 5 }, () => {
  expanded = 1;
  objective(O_EXPAND, DONE);
  next(L_02A_RELAY_RUN);
  hint(S_EXPANDED);
});

on(Destroyed, { faction: F_YOU, class: C_HQ }, () => {
  objective(O_HQ, FAILED);
  lose();
});

on(Destroyed, { faction: F_TRAINING_DRONES }, () => {
  if (finished === 0 && count(F_TRAINING_DRONES, ANY, ANY) === 0) {
    finished = 1;
    objective(O_DESTROY, DONE);
    objective(O_HQ, DONE);
    if (expanded === 1) {
      comms(S_DONE_BONUS, BOTTOM);
    }
    if (expanded === 0) {
      comms(S_DONE, BOTTOM);
    }
    win();
  }
});
`;
  doc.triggers = triggers(
    script,
    [['start'], ['landed'], ['warning'], ['first_wave'], ['second_wave'], ['expanded'], ['hq_lost'], ['drones_down', false]],
    [
      { key: 'hq', text: 'Keep your headquarters standing', state: 'hidden' },
      { key: 'destroy', text: 'Destroy every enemy unit and building', state: 'hidden' },
      { key: 'expand', text: 'Optional: field five harvesters of your own', state: 'hidden' },
    ],
  );
  await write('02-making-a-stand', doc);
}

// ---------------------------------------------------------------------------------------------------------------------
// 02a Relay Run (new): a bonus level, reached only by finishing the optional objective of level 2
// ---------------------------------------------------------------------------------------------------------------------
async function relayRun() {
  const W = 40;
  const H = 40;
  const grid = Array.from({ length: H }, () => Array.from({ length: W }, () => '0'));
  const band = (y0, gapFrom, gapTo) => {
    for (let x = 0; x < W; x++) {
      if (x >= gapFrom && x <= gapTo) continue;
      grid[y0][x] = '1';
      grid[y0 + 1][x] = '3';
      grid[y0 + 2][x] = '1';
    }
  };
  band(15, 20, 23); // the first wall, a gap at x 20 to 23
  band(26, 10, 13); // the second wall, a gap at x 10 to 13
  const rows = grid.map((r) => r.join(''));

  const doc = {
    format: 'wst-level',
    version: 2,
    seed: 404,
    meta: {
      name: 'Relay Run',
      briefing: {
        title: 'Training Range: Relay Run (bonus)',
        story: [
          'A bonus course for a commander who builds a real economy. The relay beacon sits in the far corner of the range, behind two rock walls and the drones that guard them.',
          'You only need to get one unit to the relay, but the clock is running: the range closes after eight minutes.',
        ],
        objectives: ['Move a unit of yours into the relay zone', 'Optional: silence both gate turrets'],
        tips: ['Both walls have a single gap. The corridor between them is a long walk: a fast unit pays for itself.', 'You win the moment a unit stands in the zone, fighting or not.'],
      },
    },
    terrain: { width: W, height: H, rows },
    features: [{ kind: 'vent', x: 8, y: 20 }, { kind: 'shack', x: 30, y: 22 }, { kind: 'tank', x: 28, y: 21 }],
    factions: [{ ...YOU, start: { type: 'drop', x: 6, y: 6 } }, droneFaction(null)],
    objects: [
      field(12, 11), field(13, 11), field(11, 12), field(12, 12), field(13, 13), field(12, 13),
      field(6, 32), field(7, 32), field(7, 33),
      unit(0, 'Wanderer', 22, 21), unit(0, 'Wanderer', 30, 21),
      unit(DRONES, 'Laser Turret', 18, 19, 'Gate_Turret_West'),
      unit(DRONES, 'Laser Turret', 26, 19, 'Gate_Turret_East'),
      unit(DRONES, 'Training Drone', 24, 23, 'Corridor_Drone'),
      unit(DRONES, 'Laser Turret', 28, 31, 'Relay_Turret'),
      unit(DRONES, 'Training Drone', 32, 34, 'Relay_Drone_One'),
      unit(DRONES, 'Training Drone', 34, 33, 'Relay_Drone_Two'),
    ],
    regions: [
      { name: 'Relay', x: 31, y: 31, w: 7, h: 7 },
      { name: 'Gate_One', x: 17, y: 18, w: 10, h: 8 },
      { name: 'Corridor', x: 3, y: 18, w: 34, h: 8 },
    ],
    markers: [
      { name: 'Drop', x: 6, y: 6 },
      { name: 'Relay', x: 34, y: 34 },
      { name: 'Gate_One', x: 22, y: 17 },
    ],
    paths: [],
    classes: [droneClass()],
    limits: {
      chassis: ['chassis.light', 'chassis.medium'],
      modules: ['cpu.basic', 'motor.small', 'motor.large', 'motor.turbo', 'sensor.short', 'sensor.long', 'gun.light', 'gun.cannon', 'armor.plate', 'cargo.bay', 'battery.cell', 'build.arm'],
    },
    fog: true,
    // Victory and defeat both come from the presets: a unit in the relay zone wins, and eight minutes is the time limit.
    victory: { type: 'reach-region', region: 'Relay' },
    defeat: { type: 'survive', seconds: 480 },
    triggers: [],
    strings: strings('Instructor', {
      briefing: 'Bonus course, Commander. The relay is in the far corner: get one unit into the zone before the range closes.',
      gate: 'The gate turrets cover the first wall. Take them out, or run the gap.',
      two_minutes: 'Two minutes left on the clock.',
      reached: 'Relay reached. That is how you run a range.',
    }),
  };

  const script = `// Relay Run: the presets decide the level (reach the zone to win, eight minutes is the limit); this script only guides.
on(Landed, { faction: F_YOU }, () => {
  comms(S_BRIEFING, BOTTOM);
  objective(O_REACH, SHOWN);
  objective(O_TURRETS, SHOWN);
  poi(MK_RELAY);
  highlight(R_RELAY);
  after(3000, 1);
});

on(Entered, { region: R_GATE_ONE, faction: F_YOU }, () => {
  hint(S_GATE);
});

on(Entered, { region: R_RELAY, faction: F_YOU }, () => {
  objective(O_REACH, DONE);
  comms(S_REACHED, BOTTOM);
});

on(Destroyed, { class: C_LASER_TURRET, faction: F_TRAINING_DRONES }, () => {
  if (count(F_TRAINING_DRONES, C_LASER_TURRET, ANY) === 0) {
    objective(O_TURRETS, DONE);
  }
});

on(Timer, { ids: [1] }, () => {
  hint(S_TWO_MINUTES);
  sound(SND_ALARM);
});
`;
  doc.triggers = triggers(
    script,
    [['landed'], ['gate_one'], ['relay_reached'], ['turrets_down', false], ['two_minutes']],
    [
      { key: 'reach', text: 'Move a unit of yours into the relay zone', state: 'hidden' },
      { key: 'turrets', text: 'Optional: silence every turret on the range', state: 'hidden' },
    ],
  );
  doc.meta.briefing.objectives = ['Move a unit of yours into the relay zone', 'Optional: silence every turret on the range'];
  await write('02a-relay-run', doc);
}

// ---------------------------------------------------------------------------------------------------------------------
// 03 The Gauntlet
// ---------------------------------------------------------------------------------------------------------------------
async function gauntlet() {
  const doc = await read('03-the-gauntlet');
  const bot = doc.factions.find((f) => f.kind === 'bot')?.bot ?? { skill: 2, pace: 1, home: { x: 39, y: 39 } };
  doc.factions = [{ ...YOU, start: { type: 'drop', x: 6, y: 6 } }, droneFaction(bot)];
  named(doc.objects, 'HQ', 39, 39, 'Drone_HQ');
  // The ridge beacon: the thing to hold. It stands south of the ridge, on the player's side of the wall.
  doc.objects = [...doc.objects.filter((o) => !(o.type === 'unit' && o.name === 'Ridge_Beacon')), unit(1, 'Power Pylon', 24, 14, 'Ridge_Beacon')];

  doc.regions = [
    { name: 'West_Gap', x: 7, y: 17, w: 10, h: 14 },
    { name: 'Mid_Gap', x: 19, y: 17, w: 10, h: 14 },
    { name: 'East_Gap', x: 31, y: 17, w: 10, h: 14 },
    { name: 'Wall', x: 6, y: 22, w: 36, h: 4 },
  ];
  doc.markers = [
    { name: 'Drop', x: 6, y: 6 },
    { name: 'Ridge', x: 24, y: 11 },
    { name: 'Beacon', x: 24, y: 14 },
    { name: 'Mid_Gap', x: 24, y: 23 },
    { name: 'Drone_Gate', x: 36, y: 33 },
  ];
  doc.paths = [];
  doc.classes = [droneClass()];
  doc.limits = undefined;
  // The beacon is the thing to protect, so the level ends in defeat when it falls; the drones' elimination wins as always.
  doc.victory = { type: 'eliminate' };
  doc.defeat = { type: 'destroy-named', names: ['Ridge_Beacon'] };
  doc.meta.briefing.objectives = ['Raise a Laser Turret beside one of the gaps', "Destroy the training drone's forces", 'Keep the ridge beacon standing'];

  doc.strings = strings('Instructor', {
    briefing: 'The range crew built this wall by hand, Commander. Three gaps, one ridge beacon to keep standing, and every drone has to squeeze through a gap to reach it.',
    gaps: 'Those are the gaps. Whatever you put beside one gets a free shot at everything that comes through.',
    squeeze: 'Here they come, through the gaps. Make them pay for it.',
    wave: 'The range crew is sending in the first drones. Hold the wall.',
    turret: 'A turret beside a gap: that is the idea. Keep it supplied with energy.',
    done: 'Every drone is down and the beacon still stands. That is the course finished, Commander.',
  });

  const script = `// The Gauntlet: a grace period, a Laser Turret lesson at the gaps, a scripted wave and a beacon to keep standing.
let squeezed = 0;
let turreted = 0;
let finished = 0;

on(Start, () => {
  aiOff(F_TRAINING_DRONES);
});

on(Landed, { faction: F_YOU }, () => {
  comms(S_BRIEFING, BOTTOM);
  objective(O_BEACON, SHOWN);
  objective(O_GAPS, SHOWN);
  objective(O_DESTROY, SHOWN);
  poi(MK_RIDGE);
  highlight(R_WEST_GAP);
  highlight(R_MID_GAP);
  highlight(R_EAST_GAP);
  arrow(U_RIDGE_BEACON);
  after(300, 1);
  after(1500, 2);
});

on(Timer, { ids: [1] }, () => {
  comms(S_GAPS, BOTTOM);
});

on(Timer, { ids: [2] }, () => {
  clearOverlay(ANY);
  aiOn(F_TRAINING_DRONES);
  spawn(C_TRAINING_DRONE, F_TRAINING_DRONES, MK_DRONE_GATE, 5);
  aiAttack(F_TRAINING_DRONES, MK_BEACON);
  hint(S_WAVE);
});

// A Laser Turret of your own beside any of the three gaps.
on(Built, { class: C_LASER_TURRET, faction: F_YOU, starter: 0 }, () => {
  if (turreted === 0) {
    if (count(F_YOU, C_LASER_TURRET, R_WEST_GAP) + count(F_YOU, C_LASER_TURRET, R_MID_GAP) + count(F_YOU, C_LASER_TURRET, R_EAST_GAP) > 0) {
      turreted = 1;
      objective(O_GAPS, DONE);
      hint(S_TURRET);
    }
  }
});

on(Entered, { region: R_WALL, faction: F_TRAINING_DRONES }, () => {
  if (squeezed === 0) {
    squeezed = 1;
    hint(S_SQUEEZE);
  }
});

on(Destroyed, { unit: U_RIDGE_BEACON }, () => {
  objective(O_BEACON, FAILED);
});

on(Destroyed, { faction: F_TRAINING_DRONES }, () => {
  if (finished === 0 && count(F_TRAINING_DRONES, ANY, ANY) === 0) {
    finished = 1;
    objective(O_DESTROY, DONE);
    objective(O_BEACON, DONE);
    comms(S_DONE, BOTTOM);
  }
});
`;
  doc.triggers = triggers(
    script,
    [['start'], ['landed'], ['gaps_note'], ['first_wave'], ['turret_at_gap', false], ['drones_at_wall', false], ['beacon_lost'], ['drones_down', false]],
    [
      { key: 'gaps', text: 'Raise a Laser Turret beside one of the gaps', state: 'hidden' },
      { key: 'destroy', text: "Destroy the training drone's forces", state: 'hidden' },
      { key: 'beacon', text: 'Keep the ridge beacon standing', state: 'hidden' },
    ],
  );
  await write('03-the-gauntlet', doc);
}

await makingAStand();
await relayRun();
await gauntlet();

// The bonus level sits between 02 and 03: level 2 skips it unless the optional objective is done (see its script).
const manifestPath = resolve(dir, 'campaign.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
manifest.maps = ['01-first-steps', '02-making-a-stand', '02a-relay-run', '03-the-gauntlet'];
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log('updated campaign.json');
