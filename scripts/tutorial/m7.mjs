// Mission 7, The Full Drop: a whole match against the easiest computer player. TUTORIAL_CAMPAIGN.md section 6.
import { DRONES, field, label, mission, rough, say, terrain, unit, YOU } from './lib.mjs';

/** Making a Stand's ground: a mirrored map with low rock outcrops, the corners for bases and fields in the middle. */
const STAND = [
  '32100000000000000000000001000010000000000000000000000123',
  '22110000000000000300000001000010000000300000000000001122',
  '11000000000000003300000012100121000000330000000000000011',
  '00000000000000033330000001000010000003333000000000000000',
  '00000000000000003300000001000010000000330000000000000000',
  '00000000000000000300000000000000000000300000000000000000',
  '00000000000000000100000000000000000000100000000000000000',
  '00000000000000001210000000000000000001210000000000000000',
  '00000000000000000100000000000000000000100000000000000000',
  ...Array(6).fill('00000000000000000000000000000000000000000000000000000000'),
  '00000000000000000000100000000000000100000000000000000000',
  '00000000000000000000110000000000001100000000000000000000',
  '00000000000000000000100000000000000100000000000000000000',
  '00000010000000000003000000000000000030000000000001000000',
  '00000121000000000300000000000000000000300000000012100000',
  '00000013000000000000000000000000000000000000000031000000',
  '00000003000000000000000000000000000000000000000030000000',
  '00000033300000000000000000000000000000000000000333000000',
  '00100003000000000000000000000000000000000000000030000100',
  '11211003000000000000000000000000000000000000000030011211',
  '22210012100000000000000000000000000000000000000121001222',
  '33210123210000000000000000000000000000000000001232101233',
  '44321232100000000000000000000000000000000000000123212344',
  '44321232100000000000000000000000000000000000000123212344',
  '33210123210000000000000000000000000000000000001232101233',
  '22210012100000000000000000000000000000000000000121001222',
  '11211003000000000000000000000000000000000000000030011211',
  '00100003000000000000000000000000000000000000000030000100',
  '00000033300000000000000000000000000000000000000333000000',
  '00000003000000000000000000000000000000000000000030000000',
  '00000013000000000000000000000000000000000000000031000000',
  '00000121000000000300000000000000000000300000000012100000',
  '00000010000000000003000000000000000030000000000001000000',
  '00000000000000000000100000000000000100000000000000000000',
  '00000000000000000000110000000000001100000000000000000000',
  '00000000000000000000100000000000000100000000000000000000',
  ...Array(6).fill('00000000000000000000000000000000000000000000000000000000'),
  '00000000000000000100000000000000000000100000000000000000',
  '00000000000000001210000000000000000001210000000000000000',
  '00000000000000000100000000000000000000100000000000000000',
  '00000000000000000300000000000000000000300000000000000000',
  '00000000000000003300000001000010000000330000000000000000',
  '00000000000000033330000001000010000003333000000000000000',
  '11000000000000003300000012100121000000330000000000000011',
  '22110000000000000300000001000010000000300000000000001122',
  '32100000000000000000000001000010000000000000000000000123',
];

const W = 56;
const H = 56;
/** The old ground with its outcrops broken up: low scree beside the taller rock, away from both bases. */
const ground = (x, y) => {
  const at = STAND[y][x];
  if (at !== '0') return at;
  const nearBase = (x < 21 && y < 21) || (x > 34 && y > 34);
  if (nearBase) return '0';
  const beside = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => (STAND[y + dy]?.[x + dx] ?? '0') >= '2');
  return beside && rough(x, y, 7) < 0.45 ? '1' : '0';
};

const FIELDS = [
  // The player's, by the landing site.
  [14, 15], [16, 15], [13, 12], [15, 13], [14, 13], [13, 11],
  // The drones'.
  [41, 41], [38, 44], [38, 41], [40, 44], [42, 40], [40, 42],
  // To the north east and south west, for a second run of harvesters.
  [38, 15], [40, 14], [39, 11], [41, 15], [42, 14], [15, 44], [16, 40], [15, 41], [16, 42], [13, 42], [14, 43],
  // The middle.
  [30, 28], [28, 30], [26, 30], [27, 26], [26, 29], [30, 27],
];

/** Everything the player may make: what the earlier missions taught, and a few things to discover. */
const STARTERS = [
  // All of these are raised by the pod, so none may be left out.
  'HQ', 'Small Energy Storage', 'Solar Array', 'Wind Turbine', 'Charging Pad', 'Power Pylon', 'Harvester', 'Scout', 'Builder',
  'Resource Silo', 'Steam Plant', 'Light Factory', 'Vehicle Factory', 'Tank', 'Pathfinder', 'Radar Tower', 'Spotlight Tower',
  'Mortar Truck', 'Laser Turret', 'Flak Turret', 'Repair Drone', 'Construction Tower',
  'Heavy Factory', 'Energy Storage', 'Lancer', 'Rocket Truck', 'Flak Truck', 'Hawk', 'Shield Tower',
];

/** The buildings the computer player can lose, for Seven's first complaint. */
const BUILDINGS = ['HQ', 'Charging Pad', 'Solar Array', 'Wind Turbine', 'Small Energy Storage', 'Power Pylon', 'Light Factory', 'Vehicle Factory', 'Heavy Factory', 'Resource Silo', 'Laser Turret', 'Flak Turret', 'Radar Tower', 'Spotlight Tower', 'Energy Storage', 'Steam Plant', 'Construction Tower', 'Shield Tower'];
const constant = (name) => `C_${name.toUpperCase().replaceAll(' ', '_')}`;
const buildingHandlers = BUILDINGS.map((name) => `
on(Destroyed, { faction: F_TRAINING_DRONES, class: ${constant(name)} }, () => {
  if (over === 0 && saidBuilding === 0) {
    saidBuilding = 1;
    comms(S_SEVEN_BUILDING, BOTTOM);
  }
});
`).join('');

export default mission({
  n: 7,
  id: '07-full-drop',
  name: 'The Full Drop',
  description: 'A real match, start to finish.',
  briefing: {
    title: 'The Full Drop',
    story: ["No more range walls. You drop, you build, you win. I'll only speak up if you need me."],
    objectives: ['Destroy the drone base', 'Keep your headquarters standing'],
    tips: ['Harvesters first: everything else is paid for in matter.'],
  },
  terrain: terrain(W, H, ground),
  features: [
    { kind: 'vent', x: 18, y: 23 },
    { kind: 'vent', x: 37, y: 23 },
    { kind: 'vent', x: 18, y: 32 },
    { kind: 'vent', x: 37, y: 32 },
    { kind: 'hall', x: 27, y: 45 },
    { kind: 'tank', x: 30, y: 45 },
    { kind: 'shack', x: 31, y: 45 },
    { kind: 'hall', x: 29, y: 47 },
    { kind: 'shack', x: 31, y: 22 },
    { kind: 'ruin', x: 29, y: 21 },
    { kind: 'shack', x: 28, y: 22 },
    { kind: 'shack', x: 29, y: 20 },
    { kind: 'shack', x: 24, y: 11 },
    { kind: 'hall', x: 24, y: 9 },
    { kind: 'tank', x: 23, y: 10 },
  ],
  start: { type: 'drop', x: 6, y: 6 },
  enemy: [{ slot: DRONES, name: 'Training Drones', colour: 0xff6b5b, kind: 'bot', team: 0, matter: 300, start: { type: 'none' }, bot: { skill: 0, pace: 1, home: { x: 47, y: 47 } } }],
  climate: { skies: ['dry', 'dry', 'clear', 'rain'], dayCycle: true, startTime: 0, windMin: 30, windMax: 70 },
  objects: [
    ...FIELDS.map(([x, y]) => field(x, y, 3000)),
    unit(DRONES, 'HQ', 47, 47),
    unit(DRONES, 'Charging Pad', 46, 47),
    unit(DRONES, 'Solar Array', 48, 44),
    unit(DRONES, 'Wind Turbine', 51, 49),
    unit(DRONES, 'Small Energy Storage', 52, 47, undefined, { energy: 50 }),
    unit(DRONES, 'Power Pylon', 43, 43),
    unit(DRONES, 'Harvester', 44, 48),
    unit(DRONES, 'Harvester', 43, 48),
    unit(DRONES, 'Scout', 44, 45),
    unit(DRONES, 'Scout', 43, 45),
    unit(DRONES, 'Builder', 41, 47),
  ],
  starters: STARTERS,
  regions: [{ name: 'Centre', x: 23, y: 23, w: 11, h: 11 }],
  markers: [
    { name: 'Pod', x: 8, y: 9 },
    { name: 'Middle', x: 28, y: 28 },
    { name: 'Enemy_Base', x: 48, y: 48 },
  ],
  objectives: {
    destroy: 'Destroy the drone base',
    hq: 'Keep your headquarters standing',
    harvesters: 'Optional: have six Harvesters',
    silo: 'Optional: claim the centre with a silo',
  },
  lines: {
    pip_down: say('pip', 'bright', "Pod down! We're down!"),
    welcome: say('marlow', 'plain', 'Your Builder knows the plan, and your Harvesters are already working.'),
    yours: say('marlow', 'warm', 'The rest is yours. Build up, hold your ground, then find their base and destroy it.'),
    more_harvesters: say('marlow', 'plain', "Matter first. Order a couple more Harvesters from your HQ, and they'll pay for themselves.", 'Click your headquarters, open Build Units, then click Harvester'),
    no_factory: say('marlow', 'plain', "You'll want a factory before they come looking. Have your Builder put up a Light Factory.", 'Click your Builder, open Production, pick Light Factory, then click the ground'),
    no_army: say('marlow', 'dry', "Quiet won't last. Order some Scouts or Tanks, and keep them near your HQ.", 'Click a factory, open Build Units, then click a unit'),
    pip_corner: say('pip', 'bright', 'Has anybody looked in the far corner? I could look in the far corner.'),
    sunset: say('control', 'level', "Commander, this is Control. The sun's setting at your position. Expect solar output to fall."),
    grist_ready: say('grist', 'weary', "Tank ready... My back isn't."),
    centre: say('marlow', 'dry', 'The middle is yours. Keep it that way.'),
    hq_hit: say('control', 'urgent', 'Commander, your headquarters is under attack!'),
    pip_found: say('pip', 'hushed', "Found them. That's... a lot of lights."),
    attack_base: say('marlow', 'brisk', "That's their base. Gather your fighters, charge up, then attack-move in together.", 'Select them, press [key orderAttack], then click the drone base'),
    seven_building: say('seven', 'machine', 'A building is missing. Please return it.'),
    players_hint: label('The Players table, top right, shows how both sides are doing.'),
    docs_hint: label('Docs opens the Manual at any time.'),
    seven_closed: say('seven', 'machine', 'Range closed. You were an above-average inconvenience.'),
    grist_done: say('grist', 'weary', 'Seen worse.'),
    medal: say('marlow', 'warm', "From him, that's a medal."),
    done: say('marlow', 'warm', 'Go and find a real fight, Commander.'),
    hq_lost: say('control', 'level', "Control to all units. Headquarters is lost. We're calling off the mission."),
    lost: say('marlow', 'warm', 'That one got away from you. Same pod, same ground. Go again.'),
  },
  // Timers: 1 harvesters (2:00), 2 factory (3:30), 3 army (4:30), 4 far corner (10:00), 5 Docs (5:00),
  // 6 and 7 take the outlines off again.
  script: `// The Full Drop. An adviser, not a lesson: every line plays once and only if it applies.
let started = 0;
let landed = 0;
let over = 0;
let corner = 0;
let saidSunset = 0;
let saidTank = 0;
let saidCentre = 0;
let saidHit = 0;
let saidBuilding = 0;
let saidPlayers = 0;
let playersRing = 0;
let docsRing = 0;

on(Start, () => {
  const held = aiNoAttack(F_TRAINING_DRONES, 3000);
  after(1200, 1);
  after(2100, 2);
  after(2700, 3);
  after(3000, 5);
  after(6000, 4);
});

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

on(Every, { ticks: 10 }, () => {
  if (over === 0) {
    if (landed === 0 && alive(U_HQ)) {
      landed = 1;
    }
    if (landed === 1 && !alive(U_HQ)) {
      over = 1;
      clearOverlay(ANY);
      clearPoi(ANY);
      objective(O_HQ, FAILED);
      comms(S_HQ_LOST, CRITICAL);
      commsWait(S_LOST, CRITICAL);
      lose();
    } else if (landed === 1 && count(F_TRAINING_DRONES, ANY, ANY) === 0) {
      over = 1;
      clearOverlay(ANY);
      clearPoi(ANY);
      objective(O_DESTROY, DONE);
      objective(O_HQ, DONE);
      if (objectiveState(O_HARVESTERS) === SHOWN) {
        objective(O_HARVESTERS, HIDDEN);
      }
      if (objectiveState(O_SILO) === SHOWN) {
        objective(O_SILO, HIDDEN);
      }
      comms(S_SEVEN_CLOSED, CRITICAL);
      comms(S_GRIST_DONE, CRITICAL);
      comms(S_MEDAL, CRITICAL);
      commsWait(S_DONE, CRITICAL);
      win();
    } else {
      if (objectiveState(O_HARVESTERS) === SHOWN && count(F_YOU, C_HARVESTER, ANY) >= 6) {
        objective(O_HARVESTERS, DONE);
      }
      if (saidCentre === 0 && count(F_YOU, C_RESOURCE_SILO, R_CENTRE) > 0) {
        saidCentre = 1;
        objective(O_SILO, DONE);
        comms(S_CENTRE, BOTTOM);
      }
      if (saidSunset === 0 && time() >= 840) {
        saidSunset = 1;
        comms(S_SUNSET, BOTTOM);
      }
      if (saidTank === 0 && count(F_YOU, C_TANK, ANY) > 0 && speaking() === 0) {
        saidTank = 1;
        comms(S_GRIST_READY, BOTTOM);
      }
    }
  }
});

on(Damaged, { unit: U_HQ }, () => {
  if (over === 0 && saidHit === 0 && alive(U_HQ)) {
    saidHit = 1;
    comms(S_HQ_HIT, CRITICAL);
  }
});

on(Seen, {}, () => {
  if (over === 0) {
    comms(S_PIP_FOUND, BOTTOM);
    comms(S_ATTACK_BASE, BOTTOM);
  }
});

on(Destroyed, {}, () => {
  if (over === 0 && saidPlayers === 0) {
    saidPlayers = 1;
    const ring = point(UI_PLAYERS);
    playersRing = ring;
    hint(S_PLAYERS_HINT);
    after(150, 6);
  }
});

on(Timer, { ids: [1] }, () => {
  if (over === 0 && count(F_YOU, C_HARVESTER, ANY) < 4) {
    comms(S_MORE_HARVESTERS, BOTTOM);
  }
});

on(Timer, { ids: [2] }, () => {
  if (over === 0 && count(F_YOU, C_LIGHT_FACTORY, ANY) + count(F_YOU, C_VEHICLE_FACTORY, ANY) + count(F_YOU, C_HEAVY_FACTORY, ANY) === 0) {
    comms(S_NO_FACTORY, BOTTOM);
  }
});

on(Timer, { ids: [3] }, () => {
  // One condition: a mission script cannot keep a sum in a const.
  if (over === 0 && count(F_YOU, C_SCOUT, ANY) + count(F_YOU, C_HAWK, ANY) + count(F_YOU, C_TANK, ANY) + count(F_YOU, C_LANCER, ANY) + count(F_YOU, C_MORTAR_TRUCK, ANY) + count(F_YOU, C_ROCKET_TRUCK, ANY) < 4) {
    comms(S_NO_ARMY, BOTTOM);
  }
});

on(Timer, { ids: [4] }, () => {
  if (over === 0 && corner > 0 && poiShown(corner)) {
    comms(S_PIP_CORNER, BOTTOM);
  }
});

on(Timer, { ids: [5] }, () => {
  if (over === 0) {
    const ring = point(UI_DOCS);
    docsRing = ring;
    hint(S_DOCS_HINT);
    after(150, 7);
  }
});

on(Timer, { ids: [6] }, () => {
  if (playersRing > 0) {
    clearOverlay(playersRing);
  }
});

on(Timer, { ids: [7] }, () => {
  if (docsRing > 0) {
    clearOverlay(docsRing);
  }
});
${buildingHandlers}`,
});
