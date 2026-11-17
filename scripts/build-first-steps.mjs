// Rebuilds campaigns/tutorial/maps/01-first-steps.json as an authored level (EDITOR_PLAN.md section 7, stages 2, 4, 5 and 6).
// Run from the repo root with `npx tsx scripts/build-first-steps.mjs`. It keeps the file's terrain, scenery, fields,
// wanderers and briefing, replaces the standard bot with a scripted "Training Drones" faction, and writes the result with
// the engine's own serialiser. Running it again gives the same file.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { FIGHTER_PROGRAM, parseLevel, serialiseLevel, writeMissionScript } from '../packages/engine/src/index.ts';

const path = resolve('campaigns/tutorial/maps/01-first-steps.json');
const read = parseLevel(JSON.parse(await readFile(path, 'utf8')));
if (!read.doc) throw new Error(`cannot read ${path}: ${read.errors.join('; ')}`);
const doc = read.doc;

const DRONES = 2;
const unit = (cls, x, y, name, hp = 100) => ({ type: 'unit', owner: DRONES, class: cls, x, y, hp, energy: 100, ...(name ? { name } : {}) });

// The player is slot 1 with a drop at (6, 6); the training drones replace the standard bot in slot 2.
doc.factions = [
  ...doc.factions.filter((f) => f.slot === 0 || f.slot === 1),
  { slot: DRONES, name: 'Training Drones', colour: 0xff6b5b, kind: 'scripted', team: 0, matter: 0, start: { type: 'none' } },
];

// Keep fields and neutral wanderers; the old computer base goes, the drone camp (south east) takes its place.
doc.objects = [
  ...doc.objects.filter((o) => o.type === 'field' || (o.type === 'unit' && o.owner === 0)),
  unit('Laser Turret', 37, 35, 'Camp_Turret_West'),
  unit('Laser Turret', 41, 35, 'Camp_Turret_East'),
  unit('Training Drone', 38, 38, 'Probe'),
  unit('Training Drone', 40, 38, 'Drone_Two'),
  unit('Training Drone', 39, 40, 'Drone_Three'),
];

doc.regions = [
  { name: 'Home_Fields', x: 12, y: 10, w: 7, h: 6 },
  { name: 'East_Fields', x: 29, y: 10, w: 7, h: 7 },
  { name: 'Drone_Camp', x: 35, y: 33, w: 9, h: 9 },
];
doc.markers = [
  { name: 'Drop', x: 6, y: 6 },
  { name: 'Home_Field', x: 15, y: 13 },
  { name: 'Drone_Camp', x: 39, y: 37 },
];
doc.paths = [];

// The Training Drone: a light chassis and a light gun with the starter fighter program (it follows MOVE and ATTACK orders
// and shoots what its sensor finds; a unit with no program ignores orders), never the player's to change.
const DRONE_PARTS = ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light'];
doc.classes = [{ name: 'Training Drone', parts: DRONE_PARTS, program: FIGHTER_PROGRAM, owners: [DRONES], playerMay: false, required: false, lock: 'both' }];
// What the player may design here: light chassis, the light gun, the cargo bay and the build arm (plus the parts every unit needs).
doc.limits = {
  chassis: ['chassis.light'],
  modules: ['cpu.basic', 'motor.small', 'sensor.short', 'gun.light', 'cargo.bay', 'build.arm'],
};

doc.victory = { type: 'script' };
doc.defeat = { type: 'eliminate' };

doc.strings = {
  welcome: { speaker: 'Instructor', text: 'Welcome to the range, Commander. This is your drop site: the headquarters will come down right here.' },
  fields: { speaker: 'Instructor', text: 'Those glittering fields are matter. Send your harvesters to them, and keep the silos filling.' },
  done: { speaker: 'Instructor', text: 'The range is clear. Well done, Commander: you gathered, built and fought, all in one session.' },
};

const script = `// First Steps: an opening scene, three objectives and a drone probe. The level is won by the last trigger.
on(Start, () => {
  cutscene();
  camera(MK_DROP, 140, 20);
  say(S_WELCOME);
  camera(MK_HOME_FIELD, 100, 40);
  poi(MK_HOME_FIELD);
  say(S_FIELDS);
  endCutscene();
  objective(O_HARVEST, SHOWN);
  objective(O_BUILD, SHOWN);
  objective(O_DESTROY, SHOWN);
});

// Objective 1: matter in the silos passes 1200. The drop pod lands with 1080 for the starter base, which then falls to
// about 500, so 1200 is reached only by harvesting.
on(Held, { faction: F_YOU, what: MATTER, atLeast: 1200 }, () => {
  objective(O_HARVEST, DONE);
});

// Objective 2: a structure of your own. The starter base the Builder raises on landing also fires Built, so this
// listens for the classes that base never contains (a silo or a factory). The drones send a probe twenty seconds later.
let built = 0;
on(Built, { faction: F_YOU, class: C_RESOURCE_SILO }, () => {
  if (built === 0) {
    built = 1;
    objective(O_BUILD, DONE);
    after(200, 1);
  }
});

on(Built, { faction: F_YOU, class: C_LIGHT_FACTORY }, () => {
  if (built === 0) {
    built = 1;
    objective(O_BUILD, DONE);
    after(200, 1);
  }
});

on(Timer, { ids: [1] }, () => {
  order(U_PROBE, ATTACK, MK_DROP);
});

// Objective 3: nothing of the training drones is left. A closing line, then the level is won.
let finished = 0;
on(Destroyed, { faction: F_TRAINING_DRONES }, () => {
  if (finished === 0 && count(F_TRAINING_DRONES, ANY, ANY) === 0) {
    finished = 1;
    objective(O_DESTROY, DONE);
    cutscene(RUNNING);
    say(S_DONE);
    endCutscene();
    win();
  }
});
`;

const first = doc.meta.briefing.objectives;
doc.triggers = writeMissionScript({
  script,
  triggers: [
    { name: 'intro', enabled: true, once: true },
    { name: 'harvested', enabled: true, once: true },
    { name: 'built_silo', enabled: true, once: false },
    { name: 'built_factory', enabled: true, once: false },
    { name: 'probe', enabled: true, once: true },
    { name: 'drones_down', enabled: true, once: false },
  ],
  objectives: [
    { key: 'harvest', text: first[0] ?? 'Harvest matter from the nearby fields', state: 'hidden' },
    { key: 'build', text: first[1] ?? 'Build at least one new structure', state: 'hidden' },
    { key: 'destroy', text: first[2] ?? "Destroy the training drone's forces", state: 'hidden' },
  ],
});

// Round-trip so the written file is exactly what the parser would give back.
const text = serialiseLevel(doc);
const check = parseLevel(JSON.parse(text));
if (!check.doc || check.errors.length || check.warnings.length) throw new Error(`built level is not clean: ${[...check.errors, ...check.warnings].join('; ')}`);
if (serialiseLevel(check.doc) !== text) throw new Error('built level is not canonical');
await writeFile(path, text);
console.log(`wrote ${path} (${doc.objects.length} objects)`);
