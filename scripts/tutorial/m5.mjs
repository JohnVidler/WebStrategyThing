// Mission 5, Eyes Open: scout before attacking, then shell the camp with a spotter. TUTORIAL_CAMPAIGN.md section 6.
import { FIGHTER_PROGRAM } from '../../packages/engine/src/index.ts';
import { DRONES, field, hero, label, mission, rough, say, terrain, unit, YOU } from './lib.mjs';

const W = 64;
const H = 64;
/** The drone camp's middle: a rock ring stands round it, open to the south (the pass) and by a narrow cut to the west. */
const CAMP = { x: 44, y: 20 };
const OUTCROPS = [[22, 8, 3, 3], [8, 22, 2.5, 3], [20, 40, 2.5, 2], [44, 40, 3, 3], [58, 40, 2.5, 3], [24, 14, 2.5, 3], [48, 56, 3.5, 3], [16, 16, 2, 2], [56, 58, 2, 2]];
const rock = (x, y) => {
  const edge = Math.min(x, y, W - 1 - x, H - 1 - y);
  if (edge === 0) return '3';
  if (edge === 1 && rough(x, y) < 0.55) return '2';
  // The ring round the camp.
  const d = Math.hypot(x - CAMP.x, y - CAMP.y) + (rough(x, y, 3) - 0.5) * 1.6;
  const pass = y > CAMP.y && Math.abs(x - 41) <= 3 + (rough(x, y, 4) < 0.4 ? 1 : 0);
  const cut = x < CAMP.x && Math.abs(y - 21) <= 1;
  if (d >= 12.5 && d < 16 && !pass && !cut) return d < 13.5 || d > 15 ? '2' : '4';
  // Two long ridges that split the ground into lanes.
  if (x < 22 && Math.abs(y - (33 - x * 0.2)) < 1.8 + rough(x, y, 5) * 0.8 && !(x >= 9 && x <= 13)) return x < 19 ? '3' : '1';
  if (y > 36 && Math.abs(x - (26 + (63 - y) * 0.45)) < 1.6 + rough(x, y, 6) * 0.8 && !(y >= 47 && y <= 52)) return y > 40 ? '3' : '1';
  for (const [cx, cy, r, h] of OUTCROPS) {
    const out = Math.hypot(x - cx, y - cy) + rough(x, y, 13) * 1.6;
    if (out < r) return out < r - 1.6 ? String(h) : '1';
  }
  return '0';
};

// The camp: one gun on the pass, one on the cut and one at the back, far enough apart to be taken one at a time, each with
// drones behind it. The pylon feeds the guns. The script holds their cells nearly empty (10%), so they fire only a few shots
// at a time: measured, so that three Tanks and six Scouts win with more than half left (packages/server/test/training05.test.ts).
const CAMP_UNITS = [
  unit(DRONES, 'Laser Turret', 42, 29, 'Turret_Pass', { hp: 60, energy: 10 }),
  unit(DRONES, 'Laser Turret', 35, 21, 'Turret_Cut', { hp: 60, energy: 10 }),
  unit(DRONES, 'Laser Turret', 48, 12, 'Turret_Far', { hp: 60, energy: 10 }),
  unit(DRONES, 'Power Pylon', 44, 19),
  unit(DRONES, 'Wind Turbine', 42, 22),
  unit(DRONES, 'Wind Turbine', 43, 21),
  unit(DRONES, 'Charging Pad', 46, 18),
  unit(DRONES, 'Training Drone', 47, 24, 'Guard_One'),
  unit(DRONES, 'Training Drone', 50, 22, 'Guard_Two'),
  unit(DRONES, 'Training Drone', 38, 14, 'Guard_Three'),
  unit(DRONES, 'Training Drone', 41, 13, 'Guard_Four'),
  unit(DRONES, 'Training Drone', 51, 17, 'Guard_Five'),
  unit(DRONES, 'Training Drone', 53, 14, 'Guard_Six'),
];

export default mission({
  n: 5,
  id: '05-eyes-open',
  name: 'Eyes Open',
  description: 'Scout the dark, find three beacons, and find what is behind the ridge.',
  briefing: {
    title: 'Eyes Open',
    story: ['No sunrise today, three lost beacons, and something dug in behind the ridge. Find it before it finds you.'],
    objectives: ['Find the three beacons', 'Destroy the drone camp'],
    tips: ['If your headquarters is lost, so is the mission.'],
  },
  matter: 1000,
  terrain: terrain(W, H, rock),
  features: [
    // Three ruined relays, one beside each beacon (not on its mark: a ruin hides the ground behind it).
    { kind: 'ruin', x: 7, y: 7 },
    { kind: 'ruin', x: 14, y: 21 },
    { kind: 'ruin', x: 56, y: 49 },
    { kind: 'vent', x: 7, y: 43 },
    { kind: 'shack', x: 24, y: 48 },
    { kind: 'tank', x: 16, y: 37 },
    { kind: 'hall', x: 39, y: 34 },
    { kind: 'shack', x: 40, y: 55 },
    { kind: 'tank', x: 28, y: 14 },
    { kind: 'shack', x: 58, y: 30 },
  ],
  objects: [
    // The base, in the dark: turbines, the vent and storage do the work of the sun.
    unit(YOU, 'HQ', 10, 48, 'HQ'),
    unit(YOU, 'Charging Pad', 13, 50),
    unit(YOU, 'Charging Pad', 17, 46),
    unit(YOU, 'Wind Turbine', 8, 48),
    unit(YOU, 'Wind Turbine', 8, 50),
    unit(YOU, 'Wind Turbine', 10, 52),
    unit(YOU, 'Wind Turbine', 12, 52),
    unit(YOU, 'Steam Plant', 7, 43),
    unit(YOU, 'Small Energy Storage', 8, 52, undefined, { energy: 80 }),
    unit(YOU, 'Small Energy Storage', 6, 51, undefined, { energy: 80 }),
    unit(YOU, 'Power Pylon', 12, 45),
    unit(YOU, 'Resource Silo', 6, 46),
    unit(YOU, 'Light Factory', 15, 49),
    unit(YOU, 'Vehicle Factory', 18, 51),
    unit(YOU, 'Harvester', 13, 55),
    unit(YOU, 'Harvester', 14, 55),
    unit(YOU, 'Harvester', 15, 55),
    unit(YOU, 'Harvester', 16, 55),
    unit(YOU, 'Builder', 14, 46),
    hero(YOU, 'Scout', 16, 44, 'Pip'),
    field(21, 56, 3000),
    field(22, 56, 3000),
    field(22, 55, 3000),
    field(23, 56, 3000),
    field(6, 37, 3000),
    field(7, 37, 3000),
    ...CAMP_UNITS,
    unit(DRONES, 'Training Drone', 25, 12, 'Patrol_North'),
    unit(DRONES, 'Training Drone', 46, 45, 'Patrol_East'),
  ],
  classes: [{ name: 'Training Drone', parts: ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light'], program: FIGHTER_PROGRAM, owners: [DRONES], playerMay: false, required: false, lock: 'both' }],
  starters: ['HQ', 'Harvester', 'Builder', 'Resource Silo', 'Power Pylon', 'Wind Turbine', 'Solar Array', 'Steam Plant', 'Small Energy Storage', 'Charging Pad', 'Light Factory', 'Scout', 'Vehicle Factory', 'Tank', 'Pathfinder', 'Radar Tower', 'Spotlight Tower', 'Mortar Truck'],
  climate: { skies: ['dry'], dayCycle: false, startTime: 100, windMin: 50, windMax: 70 },
  regions: [
    { name: 'Camp', x: 32, y: 9, w: 24, h: 23 },
    { name: 'Near_One', x: 5, y: 5, w: 12, h: 12 },
    { name: 'Near_Two', x: 12, y: 18, w: 12, h: 12 },
    { name: 'Near_Three', x: 49, y: 43, w: 12, h: 12 },
    // The overlook: a Pathfinder here sees the gun on the pass from outside its reach, clear of the patrol.
    { name: 'Ridge', x: 35, y: 35, w: 3, h: 3 },
  ],
  markers: [
    { name: 'Beacon_One', x: 10, y: 10 },
    { name: 'Beacon_Two', x: 17, y: 23 },
    { name: 'Beacon_Three', x: 54, y: 48 },
    { name: 'Camp', x: 42, y: 21 },
    { name: 'Ridge', x: 36, y: 36 },
    { name: 'North_A', x: 25, y: 12 },
    { name: 'North_B', x: 27, y: 44 },
    { name: 'East_A', x: 46, y: 45 },
    { name: 'East_B', x: 55, y: 34 },
  ],
  objectives: {
    pathfinder: 'Build a Pathfinder',
    beacons: 'Find the three beacons',
    radar: 'Build a Radar Tower',
    spotlight: 'Optional: light up the pass with a Spotlight Tower',
    mortars: 'Build two Mortar Trucks',
    spotter: 'Put a Pathfinder on the overlook',
    camp: 'Destroy the drone camp',
  },
  lines: {
    beacons_out: say('control', 'level', "Commander, this is Control. Three beacons have gone silent, and we can't see why from up here."),
    welcome: say('marlow', 'dry', "No sunrise today. Pip, you're with us."),
    pip_dark: say('pip', 'bright', 'In the dark? Yes!'),
    minimap: say('marlow', 'plain', "Check the small map, top left. Black is where we've never been. Dim is where we have.", 'Click or drag on the minimap to look around'),
    pathfinder: say('marlow', 'dry', "A Pathfinder is fast, unarmed and sees a long way. Order one from your Light Factory.", 'Click the Light Factory, open Build Units, then click Pathfinder'),
    pathfinder_hint: label('The Pathfinder is built at the Light Factory.'),
    pip_quick: say('pip', 'bright', "Ooh, it's quick. Not as quick as me. Is it?"),
    beacons: say('marlow', 'plain', 'Now find those three beacons. Send a scout to each marker, and stay clear of the patrols.', 'Select a Pathfinder or Pip, then right-click near a bouncing marker'),
    beacons_hint: label('Send a Pathfinder towards each bouncing marker. The minimap shows where you have not been.'),
    pip_one: say('pip', 'bright', 'Got one!'),
    one: say('marlow', 'plain', "That's one."),
    pip_two: say('pip', 'bright', "That's two!"),
    two: say('marlow', 'plain', 'Two. Keep going.'),
    pip_three: say('pip', 'bright', "Three! ... There's something behind that ridge."),
    three: say('marlow', 'hushed', 'Three. And something behind that ridge.'),
    radar: say('marlow', 'plain', "Radar finds what you can't see. Have your Builder put up a Radar Tower near your base.", 'Select your Builder, open Defence, pick Radar Tower, then click the ground'),
    radar_hint: label('Select your Builder, choose Radar Tower, and place it near your other buildings.'),
    seven_radar: say('seven', 'machine', 'A radar has been detected. Hello.'),
    spotlight: say('marlow', 'dry', "That pass is very dark. If there's matter to spare, build a Spotlight Tower to light it up.", 'Optional. It is under Defence too'),
    mortars: say('marlow', 'plain', 'Mortar Trucks fire over ridges, but only at what somebody can see. Order two from the Vehicle Factory.', 'Click the Vehicle Factory, open Build Units, then click Mortar Truck twice'),
    mortars_hint: label('Mortar Trucks are built at the Vehicle Factory.'),
    spotter: say('marlow', 'hushed', 'Now they need eyes. Send a Pathfinder to the overlook, and keep it there to watch the pass.', 'Click a Pathfinder, then right-click the outlined ground'),
    spotter_hint: label('Send a Pathfinder to the bouncing marker on the overlook.'),
    eyes_on: say('marlow', 'hushed', 'Eyes on. Now select your Mortar Trucks, and send them at the turret on the pass.', 'Select the Mortar Trucks, then right-click the turret'),
    next_gun: say('marlow', 'hushed', "That's one gun. Move your eyes up, then your trucks, and do it again until the camp's gone.", 'The trucks can only hit what a Pathfinder, a Scout or radar can see'),
    camp_hint: label('Select the Mortar Trucks and right-click a turret. Mortars silent? Keep a scout watching, and bring the trucks closer.'),
    seven_searching: say('seven', 'machine', 'Damage detected. Source not found. Searching.'),
    pip_down: say('control', 'level', 'Commander, your Scout is down. Recovery has the pilot, safe and well.'),
    seven_found: say('seven', 'machine', 'Search complete. The source was you.'),
    pip_done: say('pip', 'bright', 'Did you see that? I saw that! I saw all of it!'),
    done: say('marlow', 'warm', "They never saw you. That's how it's supposed to go."),
    hq_lost: say('control', 'level', "Control to all units. Headquarters is lost. We're calling off the mission."),
    lost: say('marlow', 'dry', 'They found you first. Look sooner next time.'),
  },
  script: `// Eyes Open. step: 1 scouting, 2 beacons, 3 radar, 4 mortars, 5 spotter, 6 the camp, 9 over. Destroying a turret early skips to 6.
let step = 1;
let want = 0;
let found = 0;
let told = 0;
let scout = 0;
let one = 0;
let two = 0;
let three = 0;
let hit = 0;
let lit = 0;
let map = 0;
let sight = 0;
let ring = 0;
let standing = 0;
let overlook = 0;
let again = 0;

on(Start, () => {
  objective(O_PATHFINDER, SHOWN);
  const m = point(UI_MINIMAP);
  map = m;
  const s = point(UI_SIGHT);
  sight = s;
  comms(S_BEACONS_OUT, BOTTOM);
  comms(S_WELCOME, BOTTOM);
  comms(S_PIP_DARK, BOTTOM);
  comms(S_MINIMAP, BOTTOM);
  comms(S_PATHFINDER, BOTTOM);
  after(450, 1);
  after(900, 2);
});

on(Interface, { action: ACT_CAMERA }, () => {
  if (map > 0) {
    clearOverlay(map);
    clearOverlay(sight);
    map = 0;
  }
});

// Scouting with anything else than a Pathfinder must work too: going near a beacon starts the hunt.
on(Entered, { region: R_NEAR_ONE, faction: F_YOU }, () => { want = 1; });
on(Entered, { region: R_NEAR_TWO, faction: F_YOU }, () => { want = 1; });
on(Entered, { region: R_NEAR_THREE, faction: F_YOU }, () => { want = 1; });
on(Timer, { ids: [2] }, () => { want = 1; });

on(Every, { ticks: 5 }, () => {
  if (step < 9 && scout === 0 && count(F_YOU, C_PATHFINDER, ANY) > 0) {
    scout = 1;
    objective(O_PATHFINDER, DONE);
    want = 1;
    if (step < 3 && alive(U_PIP)) {
      comms(S_PIP_QUICK, BOTTOM);
    }
  }
  if (step === 1 && want === 1) {
    step = 2;
    if (map > 0) {
      clearOverlay(map);
      clearOverlay(sight);
      map = 0;
    }
    objective(O_BEACONS, SHOWN);
    const a = poi(MK_BEACON_ONE);
    one = a;
    const b = poi(MK_BEACON_TWO);
    two = b;
    const c = poi(MK_BEACON_THREE);
    three = c;
    comms(S_BEACONS, BOTTOM);
    after(600, 3);
  }
  // The third beacon: on to radar.
  if (step === 2 && found >= 3 && speaking() === 0) {
    step = 3;
    objective(O_BEACONS, DONE);
    objective(O_RADAR, SHOWN);
    objective(O_SPOTLIGHT, SHOWN);
    if (count(F_YOU, C_RADAR_TOWER, ANY) === 0) {
      const r = point(UI_RADAR);
      ring = r;
      comms(S_RADAR, BOTTOM);
      comms(S_SPOTLIGHT, BOTTOM);
      after(600, 4);
      after(1200, 5);
    }
  }
  if (step === 3 && count(F_YOU, C_RADAR_TOWER, ANY) > 0) {
    step = 4;
    clearOverlay(ANY);
    objective(O_RADAR, DONE);
    objective(O_MORTARS, SHOWN);
    comms(S_SEVEN_RADAR, BOTTOM);
    comms(S_MORTARS, BOTTOM);
    after(600, 6);
  }
  if (step === 4 && count(F_YOU, C_MORTAR_TRUCK, ANY) >= 2) {
    step = 5;
    clearOverlay(ANY);
    objective(O_MORTARS, DONE);
    objective(O_SPOTTER, SHOWN);
    highlight(R_RIDGE);
    const spot = poi(MK_RIDGE);
    overlook = spot;
    comms(S_SPOTTER, BOTTOM);
    after(600, 7);
  }
  if (step === 5 && count(F_YOU, C_PATHFINDER, R_RIDGE) > 0) {
    step = 6;
    clearOverlay(ANY);
    clearPoi(overlook);
    objective(O_SPOTTER, DONE);
    objective(O_CAMP, SHOWN);
    highlight(R_CAMP);
    poi(MK_CAMP);
    comms(S_EYES_ON, BOTTOM);
    after(600, 8);
  }
  if (step >= 3 && step < 9 && lit === 0 && count(F_YOU, C_SPOTLIGHT_TOWER, ANY) > 0) {
    lit = 1;
    objective(O_SPOTLIGHT, DONE);
  }
  // A gun destroyed before the lessons are done: the rest of them are dropped. (A scratch from a passing scout does not.)
  if (step < 6 && count(F_TRAINING_DRONES, C_LASER_TURRET, ANY) < 3) {
    step = 6;
    clearOverlay(ANY);
    clearPoi(ANY);
    if (scout === 0) { objective(O_PATHFINDER, HIDDEN); }
    if (found < 3) { objective(O_BEACONS, HIDDEN); }
    if (count(F_YOU, C_RADAR_TOWER, ANY) === 0) { objective(O_RADAR, HIDDEN); }
    if (lit === 0) { objective(O_SPOTLIGHT, HIDDEN); }
    if (objectiveState(O_MORTARS) !== DONE) { objective(O_MORTARS, HIDDEN); }
    if (objectiveState(O_SPOTTER) !== DONE) { objective(O_SPOTTER, HIDDEN); }
    objective(O_CAMP, SHOWN);
    highlight(R_CAMP);
    after(600, 8);
  }
  // The first gun is down, by the lesson or without it: how to take the rest.
  if (step === 6 && again === 0 && count(F_TRAINING_DRONES, C_LASER_TURRET, ANY) < 3) {
    again = 1;
    if (count(F_TRAINING_DRONES, C_LASER_TURRET, ANY) > 0) {
      comms(S_NEXT_GUN, BOTTOM);
    }
  }
  // Its guns and its own drones; the two out on patrol do not count.
  standing = count(F_TRAINING_DRONES, C_LASER_TURRET, ANY);
  if (alive(U_GUARD_ONE)) { standing = standing + 1; }
  if (alive(U_GUARD_TWO)) { standing = standing + 1; }
  if (alive(U_GUARD_THREE)) { standing = standing + 1; }
  if (alive(U_GUARD_FOUR)) { standing = standing + 1; }
  if (alive(U_GUARD_FIVE)) { standing = standing + 1; }
  if (alive(U_GUARD_SIX)) { standing = standing + 1; }
  if (step < 9 && standing === 0) {
    step = 9;
    clearOverlay(ANY);
    clearPoi(ANY);
    objective(O_CAMP, DONE);
    comms(S_SEVEN_FOUND, CRITICAL);
    if (alive(U_PIP)) {
      comms(S_PIP_DONE, CRITICAL);
    }
    commsWait(S_DONE, CRITICAL);
    win();
  }
});

on(Seen, {}, (id) => {
  if (step === 2 && (id === one || id === two || id === three)) {
    found = found + 1;
    if (found === 1) {
      if (alive(U_PIP)) { comms(S_PIP_ONE, BOTTOM); } else { comms(S_ONE, BOTTOM); }
    }
    if (found === 2) {
      if (alive(U_PIP)) { comms(S_PIP_TWO, BOTTOM); } else { comms(S_TWO, BOTTOM); }
    }
    if (found === 3) {
      if (alive(U_PIP)) { comms(S_PIP_THREE, BOTTOM); } else { comms(S_THREE, BOTTOM); }
    }
  }
});

on(Damaged, { class: C_LASER_TURRET, faction: F_TRAINING_DRONES }, () => {
  if (hit === 0 && step < 9) {
    hit = 1;
    comms(S_SEVEN_SEARCHING, BOTTOM);
  }
});

// Radar never built: on to the mortars anyway, so the mission cannot stall.
on(Timer, { ids: [5] }, () => {
  if (step === 3) {
    step = 4;
    clearOverlay(ANY);
    objective(O_MORTARS, SHOWN);
    comms(S_MORTARS, BOTTOM);
    after(600, 6);
  }
});

on(Built, { class: C_RADAR_TOWER, faction: F_YOU }, () => {
  if (step >= 4 && step < 9 && objectiveState(O_RADAR) === SHOWN) {
    objective(O_RADAR, DONE);
    comms(S_SEVEN_RADAR, BOTTOM);
  }
});

on(Timer, { ids: [1] }, () => {
  if (step < 3 && scout === 0) {
    hint(S_PATHFINDER_HINT);
    after(450, 1);
  }
});

on(Timer, { ids: [3] }, () => {
  if (step === 2) {
    hint(S_BEACONS_HINT);
    after(600, 3);
  }
});

on(Timer, { ids: [4] }, () => {
  if (step === 3) {
    hint(S_RADAR_HINT);
    after(600, 4);
  }
});

on(Timer, { ids: [6] }, () => {
  if (step === 4) {
    hint(S_MORTARS_HINT);
    after(600, 6);
  }
});

on(Timer, { ids: [7] }, () => {
  if (step === 5) {
    hint(S_SPOTTER_HINT);
    after(600, 7);
  }
});

on(Timer, { ids: [8] }, () => {
  if (step === 6) {
    hint(S_CAMP_HINT);
    after(600, 8);
  }
});

// The drones are kept charged, and the two patrols walk their lanes.
on(Every, { ticks: 100 }, () => {
  setEnergy(U_GUARD_ONE, 100);
  setEnergy(U_GUARD_TWO, 100);
  setEnergy(U_GUARD_THREE, 100);
  setEnergy(U_GUARD_FOUR, 100);
  setEnergy(U_GUARD_FIVE, 100);
  setEnergy(U_GUARD_SIX, 100);
  setEnergy(U_PATROL_NORTH, 100);
  setEnergy(U_TURRET_PASS, 10);
  setEnergy(U_TURRET_CUT, 10);
  setEnergy(U_TURRET_FAR, 10);
  setEnergy(U_PATROL_EAST, 100);
});

on(Start, () => {
  patrol(U_PATROL_NORTH, MK_NORTH_A, MK_NORTH_B);
  patrol(U_PATROL_EAST, MK_EAST_A, MK_EAST_B);
});

on(Destroyed, { unit: U_PIP }, () => {
  if (step < 9) {
    comms(S_PIP_DOWN, BOTTOM);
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
