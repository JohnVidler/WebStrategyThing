// Rebuilds the Digital Chaos (storyline) campaign as authored levels, using the level editor's features (see
// design-docs/narrative/single-player/NOTES.md for the design of every level, and EDITOR_PLAN.md section 7 for the gaps found):
//   01-landfall        opening scene, comms, a bot with a grace period, scripted raiders, an optional side trip that
//                      branches to the bonus level
//   01a-dead-relay     (new, bonus) hold a relay for four minutes at night: survive victory, destroy-named defeat
//   02-the-long-ridge  armour and cannon lessons (limits), lanes through the ridges, a parley (ask) that branches
//   03-the-citadel     four gated Citadel with a guard faction and a core, then the fragment; two closing choices
//   03a-the-quiet-gate (new, branch) a stealth run with no weapons to design, reach-region victory
//   campaign.json      maps in play order, epilogue
// Run from the repo root with `npx tsx scripts/build-storyline-levels.mjs`. Existing terrain, scenery, fields, wanderers
// and the opposing bases of the three original levels are kept; everything else is rewritten. The files are written
// with the engine's own serialiser, so running this again gives identical files.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { FIGHTER_PROGRAM, parseLevel, serialiseLevel, writeMissionScript } from '../packages/engine/src/index.ts';

const dir = resolve('campaigns/storyline');
const YOU = { slot: 1, name: 'You', colour: 0x4ea7ff, kind: 'player', team: 0, matter: 0 };

async function read(id) {
  const parsed = parseLevel(JSON.parse(await readFile(resolve(dir, 'maps', `${id}.json`), 'utf8')));
  if (!parsed.doc) throw new Error(`cannot read ${id}: ${parsed.errors.join('; ')}`);
  return parsed.doc;
}

async function write(id, doc) {
  const text = serialiseLevel(doc);
  const check = parseLevel(JSON.parse(text));
  if (!check.doc || check.errors.length || check.warnings.length) throw new Error(`${id} is not clean: ${[...check.errors, ...check.warnings].join('; ')}`);
  if (serialiseLevel(check.doc) !== text) throw new Error(`${id} is not canonical`);
  await writeFile(resolve(dir, 'maps', `${id}.json`), text);
  console.log(`wrote ${id} (${doc.objects.length} objects)`);
}

const unit = (owner, cls, x, y, name, hp = 100) => ({ type: 'unit', owner, class: cls, x, y, hp, energy: 100, ...(name ? { name } : {}) });
const field = (x, y, amount = 3000) => ({ type: 'field', x, y, amount });
const named = (objects, cls, x, y, name) => {
  const o = objects.find((q) => q.type === 'unit' && q.class === cls && q.x === x && q.y === y);
  if (!o) throw new Error(`no ${cls} at ${x},${y}`);
  o.name = name;
};
const triggers = (script, list, objectives) => writeMissionScript({ script, triggers: list.map(([name, once = true]) => ({ name, enabled: true, once })), objectives });
const strings = (lines) => Object.fromEntries(Object.entries(lines).map(([k, [speaker, text]]) => [k, { speaker, text }]));
const faction = (slot, name, colour, kind, extra = {}) => ({ slot, name, colour, kind, team: 0, matter: 0, start: { type: 'none' }, ...extra });
const cls = (name, parts, owner) => ({ name, parts, program: FIGHTER_PROGRAM, owners: [owner], playerMay: false, required: false, lock: 'both' });

const BODY = ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light'];
const ARMOURED = ['chassis.medium', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light', 'armor.plate'];
const KIT = ['cpu.basic', 'motor.small', 'sensor.short', 'gun.light', 'cargo.bay', 'battery.cell', 'build.arm'];

/** The nearest tile to (x, y) where a size-by-size square (plus a one tile border) is open ground, free of placed things. */
function spot(doc, x, y, size = 3) {
  const rows = doc.terrain.rows;
  const taken = new Set();
  for (const o of doc.objects) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) taken.add(`${o.x + dx},${o.y + dy}`);
  for (let r = 0; r < 40; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const sx = x + dx;
        const sy = y + dy;
        let ok = true;
        for (let j = -1; j <= size && ok; j++) for (let i = -1; i <= size && ok; i++) ok = rows[sy + j]?.[sx + i] === '0' && !taken.has(`${sx + i},${sy + j}`);
        if (ok) return { x: sx, y: sy };
      }
    }
  }
  throw new Error(`no open ground near ${x},${y}`);
}
function place(doc, owner, clsName, x, y, name, size = 3) {
  const p = spot(doc, x, y, size);
  doc.objects.push(unit(owner, clsName, p.x, p.y, name));
  return p;
}

// ---------------------------------------------------------------------------------------------------------------------
// 01 Landfall
// ---------------------------------------------------------------------------------------------------------------------
async function landfall() {
  const doc = await read('01-landfall');
  const FRAG = 2;
  doc.factions = [{ ...YOU, start: { type: 'drop', x: 6, y: 6 } }, faction(FRAG, 'Local Fragment', 0xff6b5b, 'bot', { matter: 300, bot: doc.factions.find((f) => f.kind === 'bot')?.bot ?? { skill: 2, pace: 1, home: { x: 55, y: 55 } } })];
  named(doc.objects, 'HQ', 55, 55, 'Fragment_HQ');
  // A dead relay the fragment left standing north of the middle: the optional side trip.
  if (!doc.objects.some((o) => o.name === 'Dead_Relay')) place(doc, 0, 'Power Pylon', 32, 12, 'Dead_Relay');
  const relay = doc.objects.find((o) => o.name === 'Dead_Relay');

  doc.regions = [
    { name: 'Home_Fields', x: 12, y: 10, w: 7, h: 7 },
    { name: 'Dead_Relay', x: relay.x - 4, y: relay.y - 4, w: 9, h: 9 },
    { name: 'Approach', x: 38, y: 38, w: 12, h: 10 },
    { name: 'Fragment_Base', x: 46, y: 46, w: 17, h: 17 },
  ];
  doc.markers = [
    { name: 'Drop', x: 6, y: 6 },
    { name: 'Relay', x: relay.x, y: relay.y },
    { name: 'Raid_Gate', x: 44, y: 44 },
  ];
  doc.paths = [];
  doc.classes = [cls('Fragment Raider', BODY, FRAG)];
  doc.victory = { type: 'script' };
  doc.defeat = { type: 'eliminate' };
  doc.meta.briefing.story = [
    'Your drop pod hit the surface hard but whole. The ground is open and the fields are rich, which is exactly why the local fragment will come for it.',
    '[say Echo]I am Echo, a relay that stayed awake. I can see your pod on the ridge scan. Dig in, build up and I will tell you what I can.',
    '[say]Hold the position until you know what you are facing.',
  ];
  doc.meta.briefing.objectives = ['Field three harvesters and raise a structure of your own', "Defeat the local fragment's forces", 'Optional: investigate the dead relay north of the middle'];

  doc.strings = strings({
    echo_1: ['Echo', 'You made it down. I am Echo, a relay that stayed awake. This is your drop site: the headquarters will rise right here.'],
    echo_2: ['Echo', 'There is matter in these fields: harvesters first, then anything you like. And there is an old relay of mine to the north east. Something there is still sending.'],
    warning: ['Echo', 'Scouts report the local fragment massing south east of the middle. Walls and turrets before engines.'],
    raid: ['Echo', 'They are coming for your drop site. All of them at once.'],
    econ: ['Echo', 'Three harvesters at work. That is an economy.'],
    signal: ['Echo', 'You found my relay. It is still broadcasting, but only to a place I cannot reach from here. There is a bonus job in it, if you have the nerve after this fight.'],
    done: ['Echo', 'The local fragment has gone quiet. Good work, Commander. The ridges are next.'],
    done_signal: ['Echo', 'The local fragment has gone quiet. And you found the relay first: I will take you to what it is sending.'],
  });

  const script = `// Landfall: an opening scene once the pod is down, a grace period, two scripted raids, an optional side trip that opens the
// bonus level, and a win when the local fragment is gone.
let signalled = 0;
let finished = 0;

on(Start, () => {
  next(L_02_THE_LONG_RIDGE);
  aiOff(F_LOCAL_FRAGMENT);
});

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

on(Held, { faction: F_YOU, what: UNITS, class: C_HARVESTER, atLeast: 3 }, () => {
  objective(O_ECON, DONE);
  hint(S_ECON);
});

on(Entered, { region: R_DEAD_RELAY, faction: F_YOU }, () => {
  signalled = 1;
  objective(O_RELAY, DONE);
  next(L_01A_DEAD_RELAY);
  comms(S_SIGNAL, CRITICAL);
  effect(FX_SPARKS, MK_RELAY, 3);
  sound(SND_PING);
});

on(Timer, { ids: [1] }, () => {
  hint(S_WARNING);
  highlight(R_APPROACH);
  sound(SND_ALARM);
});

on(Timer, { ids: [2] }, () => {
  clearOverlay(ANY);
  aiOn(F_LOCAL_FRAGMENT);
  spawn(C_FRAGMENT_RAIDER, F_LOCAL_FRAGMENT, MK_RAID_GATE, 3);
  aiAttack(F_LOCAL_FRAGMENT, MK_DROP);
  comms(S_RAID, CRITICAL);
});

on(Destroyed, { faction: F_YOU, class: C_HQ }, () => {
  lose();
});

on(Destroyed, { faction: F_LOCAL_FRAGMENT }, () => {
  if (finished === 0 && count(F_LOCAL_FRAGMENT, ANY, ANY) === 0) {
    finished = 1;
    objective(O_FRAGMENT, DONE);
    cutscene(RUNNING);
    if (signalled === 1) {
      say(S_DONE_SIGNAL);
    }
    if (signalled === 0) {
      say(S_DONE);
    }
    endCutscene();
    win();
  }
});
`;
  doc.triggers = triggers(
    script,
    [['start'], ['landed'], ['harvesters'], ['found_relay'], ['warning'], ['raid'], ['hq_lost'], ['fragment_down', false]],
    [
      { key: 'econ', text: 'Field three harvesters', state: 'hidden' },
      { key: 'fragment', text: "Defeat the local fragment's forces", state: 'hidden' },
      { key: 'relay', text: 'Optional: investigate the dead relay', state: 'hidden' },
    ],
  );
  await write('01-landfall', doc);
}

// ---------------------------------------------------------------------------------------------------------------------
// 01a Dead Relay (new, bonus): hold the relay at night
// ---------------------------------------------------------------------------------------------------------------------
async function deadRelay() {
  const W = 48;
  const H = 48;
  const g = Array.from({ length: H }, () => Array.from({ length: W }, () => '0'));
  const rock = (x0, y0, w, h, c = '2') => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) g[y][x] = c; };
  rock(22, 6, 3, 14); // a ridge north of the relay that funnels raiders from the east
  rock(10, 30, 14, 3); // a ledge south west of it
  rock(30, 24, 3, 12, '3');
  const SWARM = 2;
  const doc = {
    format: 'wst-level', version: 2, seed: 311,
    meta: {
      name: 'The Dead Relay',
      briefing: {
        title: 'Bonus: The Dead Relay',
        story: [
          'The relay you found was never dead. It has been waiting for a stronger signal, and the fragment can hear it too.',
          '[say Echo]Give me four minutes of power and I can finish the upload. Do not let the pylon fall. They will come at night, from the south east.',
        ],
        objectives: ['Keep the relay pylon standing for four minutes'],
        tips: ['The pylon is close to your base: turrets near it will see the raiders first.', 'It is night: sensors reach less far. A long sensor on a scout pays off.'],
      },
    },
    terrain: { width: W, height: H, rows: g.map((r) => r.join('')) },
    features: [{ kind: 'vent', x: 12, y: 20 }, { kind: 'ruin', x: 36, y: 12 }],
    factions: [{ ...YOU, start: { type: 'drop', x: 6, y: 6 } }, faction(SWARM, 'Static Swarm', 0xc080ff, 'bot', { matter: 200, bot: { skill: 1, pace: 2, home: { x: 40, y: 40 } } })],
    objects: [
      field(11, 9), field(12, 9), field(10, 11), field(11, 11), field(12, 12),
      field(20, 24), field(21, 24), field(21, 25), field(36, 6), field(37, 7),
      unit(0, 'Wanderer', 28, 22), unit(0, 'Wanderer', 18, 38),
      unit(1, 'Power Pylon', 16, 15, 'Relay_Core'),
      unit(SWARM, 'HQ', 40, 40, 'Swarm_HQ'),
      unit(SWARM, 'Laser Turret', 36, 36, 'Swarm_Turret_One'),
      unit(SWARM, 'Laser Turret', 42, 34, 'Swarm_Turret_Two'),
    ],
    regions: [
      { name: 'Relay_Yard', x: 12, y: 11, w: 10, h: 10 },
      { name: 'Swarm_Camp', x: 33, y: 33, w: 12, h: 12 },
    ],
    markers: [{ name: 'Drop', x: 6, y: 6 }, { name: 'Relay', x: 16, y: 15 }, { name: 'Swarm_Gate', x: 34, y: 30 }],
    paths: [],
    classes: [cls('Static Drone', BODY, SWARM)],
    climate: { skies: ['dry', 'mist'], startTime: 84, dayCycle: false, lightMin: 0, lightMax: 30 },
    fog: true,
    victory: { type: 'survive', seconds: 240 },
    defeat: { type: 'destroy-named', names: ['Relay_Core'] },
    triggers: [],
    strings: strings({
      briefing: ['Echo', 'Four minutes of power, Commander. Keep the relay pylon standing and I will do the rest.'],
      wave1: ['Echo', 'First wave, south east, and it is dark. Lights are on your side of the hill.'],
      wave2: ['Echo', 'Bigger this time. Pull your turrets in around the pylon.'],
      wave3: ['Echo', 'The last wave. Hold on.'],
      one_minute: ['Echo', 'One minute of upload left.'],
      done: ['Echo', 'Upload complete. I know where the fragment keeps its signal now: the long ridge, east of here.'],
    }),
  };
  doc.meta.briefing.objectives = ['Keep the relay pylon standing for four minutes'];

  const script = `// The Dead Relay: the presets decide the level (survive four minutes to win, the relay pylon falling loses). The script sends
// three scripted waves, warns, and speaks.
on(Start, () => {
  aiOff(F_STATIC_SWARM);
});

on(Landed, { faction: F_YOU }, () => {
  comms(S_BRIEFING, BOTTOM);
  objective(O_HOLD, SHOWN);
  arrow(U_RELAY_CORE);
  highlight(R_RELAY_YARD);
  after(600, 1);
  after(1000, 2);
  after(1500, 3);
  after(1800, 4);
});

on(Timer, { ids: [1] }, () => {
  clearOverlay(ANY);
  aiOn(F_STATIC_SWARM);
  spawn(C_STATIC_DRONE, F_STATIC_SWARM, MK_SWARM_GATE, 3);
  aiAttack(F_STATIC_SWARM, MK_RELAY);
  comms(S_WAVE1, CRITICAL);
  sound(SND_ALARM);
});

on(Timer, { ids: [2] }, () => {
  spawn(C_STATIC_DRONE, F_STATIC_SWARM, MK_SWARM_GATE, 4);
  aiAttack(F_STATIC_SWARM, MK_RELAY);
  comms(S_WAVE2, CRITICAL);
});

on(Timer, { ids: [3] }, () => {
  spawn(C_STATIC_DRONE, F_STATIC_SWARM, MK_SWARM_GATE, 5);
  aiAttack(F_STATIC_SWARM, MK_RELAY);
  comms(S_WAVE3, CRITICAL);
});

on(Timer, { ids: [4] }, () => {
  hint(S_ONE_MINUTE);
});

on(Destroyed, { unit: U_RELAY_CORE }, () => {
  objective(O_HOLD, FAILED);
});

on(Every, { ticks: 50 }, () => {
  if (time() >= 2390) {
    objective(O_HOLD, DONE);
    comms(S_DONE, BOTTOM);
    disable(T_UPLOAD);
  }
});
`;
  doc.triggers = triggers(
    script,
    [['start'], ['landed'], ['wave_one'], ['wave_two'], ['wave_three'], ['one_minute'], ['relay_lost'], ['upload', false]],
    [{ key: 'hold', text: 'Keep the relay pylon standing for four minutes', state: 'hidden' }],
  );
  await write('01a-dead-relay', doc);
}

// ---------------------------------------------------------------------------------------------------------------------
// 02 The Long Ridge
// ---------------------------------------------------------------------------------------------------------------------
async function longRidge() {
  const doc = await read('02-the-long-ridge');
  const RIVAL = 2;
  doc.factions = [{ ...YOU, start: { type: 'drop', x: 6, y: 6 } }, faction(RIVAL, 'Rival Fragment', 0xffb347, 'bot', { matter: 300, bot: doc.factions.find((f) => f.kind === 'bot')?.bot ?? { skill: 2, pace: 1, home: { x: 71, y: 47 } } })];
  named(doc.objects, 'HQ', 71, 47, 'Rival_HQ');
  doc.regions = [
    { name: 'North_Lane', x: 30, y: 3, w: 20, h: 7 },
    { name: 'Centre_Gap', x: 34, y: 26, w: 12, h: 4 },
    { name: 'South_Lane', x: 30, y: 46, w: 20, h: 7 },
    { name: 'East_Side', x: 47, y: 0, w: 33, h: 56 },
    { name: 'Rival_Camp', x: 62, y: 38, w: 16, h: 16 },
  ];
  doc.markers = [
    { name: 'Drop', x: 6, y: 6 },
    { name: 'Centre_Gap', x: 40, y: 28 },
    { name: 'North_Lane', x: 40, y: 6 },
    { name: 'Rival_Gate', x: 58, y: 40 },
  ];
  doc.paths = [];
  doc.classes = [cls('Ridge Raider', ARMOURED, RIVAL), { name: 'Ridge Guard', parts: [...ARMOURED, 'armor.plate'], program: FIGHTER_PROGRAM, owners: [1], playerMay: true, required: false, lock: 'none' }];
  // This chapter teaches armour and the cannon: medium hulls, plates (two to a design) and cannons join the light kit.
  doc.limits = {
    chassis: ['chassis.light', 'chassis.medium'],
    modules: [...KIT, 'motor.large', 'gun.cannon', 'armor.plate', 'repair.beam'],
    counts: { 'armor.plate': 2 },
  };
  doc.victory = { type: 'script' };
  doc.defeat = { type: 'eliminate' };
  doc.meta.briefing.story = [
    'Scouts report a rival fragment dug in beyond a pair of long ridges. The only ways through are the lanes between them, and they know it.',
    '[say Echo]The relay upload gave me their signal. They are more careful than the local fragment: armour, and a leader who still speaks.',
    '[say]Bring more than you think you need.',
  ];
  doc.meta.briefing.objectives = ['Break through the ridge lanes', 'Settle the rival fragment: destroy it, or hear its terms'];
  doc.meta.briefing.tips = ['Narrow lanes favour defenders. Strike from more than one direction.', 'Armour plates are cheap, and the cannon hits harder than the light gun. A design may carry two plates here.'];

  doc.strings = strings({
    briefing: ['Echo', 'Two ridges, three lanes, one rival. They have armoured raiders; plates and cannons are open to you here.'],
    warning: ['Echo', 'Armoured raiders are gathering at the rival gate. Plates are cheap: use them.'],
    raid: ['Echo', 'The first raiders are through the gap and coming for your drop site.'],
    through: ['Echo', 'You are through the ridges. Be careful: the rival is listening.'],
    parley: ['Warden', 'This is the Warden of the Rival Fragment. You have broken my ridge. Stand down, and I will open a back way to the Citadel for you. Press on, and you will have to take every gate.'],
    prompt: ['Echo', 'The Warden is offering terms. Hear them out, or fight on?'],
    opt_hear: ['', 'Hear the terms'],
    opt_fight: ['', 'Fight on'],
    terms: ['Warden', 'Wise. My raiders are standing down. Follow the quiet gate and you will not meet a single sentry.'],
    defiant: ['Warden', 'Then come and take it. Every raider I have will meet you at my gate.'],
    done: ['Echo', 'The rival fragment is silent. The Citadel is next, and its four gates are all that is left.'],
  });

  const script = `// The Long Ridge: lanes through the ridges, armoured raiders, and a parley the player answers with ask. Accepting ends the
// level at once and takes the campaign to the quiet gate; fighting on goes to the Citadel.
let asked = 0;
let spared = 0;
let finished = 0;

on(Start, () => {
  next(L_03_THE_CITADEL);
  aiOff(F_RIVAL_FRAGMENT);
});

on(Landed, { faction: F_YOU }, () => {
  comms(S_BRIEFING, BOTTOM);
  objective(O_LANES, SHOWN);
  objective(O_RIVAL, SHOWN);
  poi(MK_CENTRE_GAP);
  poi(MK_NORTH_LANE);
  after(1800, 1);
  after(2700, 2);
});

on(Timer, { ids: [1] }, () => {
  hint(S_WARNING);
  highlight(R_NORTH_LANE);
  highlight(R_CENTRE_GAP);
  highlight(R_SOUTH_LANE);
});

on(Timer, { ids: [2] }, () => {
  clearOverlay(ANY);
  aiOn(F_RIVAL_FRAGMENT);
  spawn(C_RIDGE_RAIDER, F_RIVAL_FRAGMENT, MK_RIVAL_GATE, 3);
  aiAttack(F_RIVAL_FRAGMENT, MK_DROP);
  comms(S_RAID, CRITICAL);
});

on(Entered, { region: R_EAST_SIDE, faction: F_YOU }, () => {
  if (asked === 0) {
    asked = 1;
    objective(O_LANES, DONE);
    comms(S_THROUGH, BOTTOM);
    ask(S_PROMPT, S_OPT_HEAR, S_OPT_FIGHT);
  }
});

on(PlayerChoice, { choice: 1 }, () => {
  if (spared === 0) {
    spared = 1;
    aiOff(F_RIVAL_FRAGMENT);
    next(L_03A_THE_QUIET_GATE);
    objective(O_RIVAL, DONE);
    cutscene(RUNNING);
    say(S_TERMS);
    endCutscene();
    win();
  }
});

on(PlayerChoice, { choice: 2 }, () => {
  comms(S_DEFIANT, BOTTOM);
  aiPace(F_RIVAL_FRAGMENT, 60);
  aiAttack(F_RIVAL_FRAGMENT, MK_DROP);
});

on(Destroyed, { faction: F_YOU, class: C_HQ }, () => {
  lose();
});

on(Destroyed, { faction: F_RIVAL_FRAGMENT }, () => {
  if (finished === 0 && spared === 0 && count(F_RIVAL_FRAGMENT, ANY, ANY) === 0) {
    finished = 1;
    objective(O_LANES, DONE);
    objective(O_RIVAL, DONE);
    comms(S_DONE, BOTTOM);
    win();
  }
});
`;
  doc.triggers = triggers(
    script,
    [['start'], ['landed'], ['warning'], ['raid'], ['through', false], ['hear_terms', false], ['fight_on', false], ['hq_lost'], ['rival_down', false]],
    [
      { key: 'lanes', text: 'Break through the ridge lanes', state: 'hidden' },
      { key: 'rival', text: 'Settle the rival fragment: destroy it, or hear its terms', state: 'hidden' },
    ],
  );
  await write('02-the-long-ridge', doc);
}

// ---------------------------------------------------------------------------------------------------------------------
// 03 The Citadel
// ---------------------------------------------------------------------------------------------------------------------
async function citadel() {
  const doc = await read('03-the-citadel');
  const FRAG = 2;
  const GUARD = 3;
  doc.factions = [
    { ...YOU, start: { type: 'drop', x: 6, y: 6 } },
    faction(FRAG, 'The Fragment', 0xff6b5b, 'bot', { matter: 300, bot: doc.factions.find((f) => f.kind === 'bot')?.bot ?? { skill: 2, pace: 1, home: { x: 87, y: 71 } } }),
    faction(GUARD, 'Citadel Guard', 0xffd24a, 'scripted'),
  ];
  named(doc.objects, 'HQ', 87, 71, 'Fragment_HQ');
  // The Citadel proper: a core at the heart of the walls and a turret pair at each of the four gates.
  doc.objects = doc.objects.filter((o) => !(o.type === 'unit' && o.owner === GUARD));
  const core = place(doc, GUARD, 'HQ', 47, 33, 'Citadel_Core', 4);
  place(doc, GUARD, 'Laser Turret', 44, 16, 'Gate_North_One');
  place(doc, GUARD, 'Laser Turret', 51, 16, 'Gate_North_Two');
  place(doc, GUARD, 'Laser Turret', 44, 63, 'Gate_South_One');
  place(doc, GUARD, 'Laser Turret', 51, 63, 'Gate_South_Two');
  place(doc, GUARD, 'Laser Turret', 28, 36, 'Gate_West_One');
  place(doc, GUARD, 'Laser Turret', 28, 43, 'Gate_West_Two');
  place(doc, GUARD, 'Laser Turret', 67, 36, 'Gate_East_One');
  place(doc, GUARD, 'Laser Turret', 67, 43, 'Gate_East_Two');
  doc.regions = [
    { name: 'Gate_North', x: 42, y: 12, w: 13, h: 9 },
    { name: 'Gate_South', x: 42, y: 59, w: 13, h: 9 },
    { name: 'Gate_West', x: 24, y: 34, w: 10, h: 12 },
    { name: 'Gate_East', x: 62, y: 34, w: 10, h: 12 },
    { name: 'Court', x: core.x - 5, y: core.y - 5, w: 14, h: 14 },
    { name: 'Fragment_Base', x: 76, y: 60, w: 18, h: 18 },
  ];
  doc.markers = [
    { name: 'Drop', x: 6, y: 6 },
    { name: 'Citadel', x: core.x, y: core.y },
    { name: 'Gate_North', x: 48, y: 15 },
    { name: 'Gate_South', x: 48, y: 64 },
    { name: 'Raid_Gate', x: 70, y: 62 },
  ];
  doc.paths = [];
  doc.classes = [cls('Citadel Sentry', ARMOURED, GUARD), cls('Fragment Raider', ARMOURED, FRAG)];
  doc.victory = { type: 'script' };
  doc.defeat = { type: 'eliminate' };
  doc.meta.briefing.story = [
    'At the centre of the network stands the Citadel: walls, four gates and the fragment that started it all.',
    '[say Echo]Two things hold the Citadel up: its guard at the gates, and the fragment in the far corner that feeds it. Break one and the other weakens.',
    '[say]End it here, or the partitions will never open.',
  ];
  doc.meta.briefing.objectives = ['Breach the Citadel: destroy its core', "Destroy the fragment's forces"];
  doc.meta.briefing.tips = ['Four gates means four places to defend, and four ways in.', 'The core is guarded by turrets at every gate: bring something that outranges them.'];

  doc.strings = strings({
    briefing: ['Echo', 'This is the last of it, Commander: the Citadel core at the centre, and the fragment in the far corner. Four gates, four ways in.'],
    gates: ['Echo', 'Every gate is covered by a turret pair. Whichever you choose, they get the first shot.'],
    raid: ['Echo', 'The fragment is sending everything it has: the raiders are heading for your drop site.'],
    breach: ['Echo', 'You are inside the walls. The core is in the courtyard.'],
    core_down: ['Echo', 'The Citadel core is silent. Now finish the fragment.'],
    prompt: ['Echo', 'It is over, Commander. The network is yours to set: open the partitions, or seal them for safety?'],
    opt_open: ['', 'Open the partitions'],
    opt_seal: ['', 'Seal them'],
    open: ['Echo', 'Open, then. Everything the fragments hoarded will flow again. It will be loud for a while.'],
    seal: ['Echo', 'Sealed. Quiet, and safe, and each fragment on its own. Perhaps that is wiser.'],
  });

  const script = `// The Citadel: a guard faction at four gates and a core at the heart, the fragment in the far corner, and a closing choice.
let core = 0;
let breached = 0;
let finished = 0;

on(Start, () => {
  next(END);
  aiOff(F_THE_FRAGMENT);
});

on(Landed, { faction: F_YOU }, () => {
  comms(S_BRIEFING, BOTTOM);
  objective(O_CORE, SHOWN);
  objective(O_FRAGMENT, SHOWN);
  poi(MK_CITADEL);
  after(600, 1);
  after(2400, 2);
});

on(Timer, { ids: [1] }, () => {
  hint(S_GATES);
  highlight(R_GATE_NORTH);
  highlight(R_GATE_SOUTH);
  highlight(R_GATE_WEST);
  highlight(R_GATE_EAST);
});

on(Timer, { ids: [2] }, () => {
  clearOverlay(ANY);
  aiOn(F_THE_FRAGMENT);
  spawn(C_FRAGMENT_RAIDER, F_THE_FRAGMENT, MK_RAID_GATE, 4);
  aiAttack(F_THE_FRAGMENT, MK_DROP);
  comms(S_RAID, CRITICAL);
});

on(Entered, { region: R_COURT, faction: F_YOU }, () => {
  if (breached === 0) {
    breached = 1;
    comms(S_BREACH, BOTTOM);
    sound(SND_BEACON);
  }
});

on(Destroyed, { faction: F_YOU, class: C_HQ }, () => {
  lose();
});

on(Destroyed, { unit: U_CITADEL_CORE }, () => {
  core = 1;
  objective(O_CORE, DONE);
  effect(FX_EXPLOSION, MK_CITADEL, 6);
  sound(SND_RUMBLE);
  hint(S_CORE_DOWN);
});

on(Destroyed, { faction: F_THE_FRAGMENT }, () => {
  if (finished === 0 && core === 1 && count(F_THE_FRAGMENT, ANY, ANY) === 0) {
    finished = 1;
    objective(O_FRAGMENT, DONE);
    ask(S_PROMPT, S_OPT_OPEN, S_OPT_SEAL);
  }
});

on(Destroyed, { unit: U_CITADEL_CORE }, () => {
  if (core === 1 && finished === 0 && count(F_THE_FRAGMENT, ANY, ANY) === 0) {
    finished = 1;
    objective(O_FRAGMENT, DONE);
    ask(S_PROMPT, S_OPT_OPEN, S_OPT_SEAL);
  }
});

on(PlayerChoice, { choice: 1 }, () => {
  cutscene(RUNNING);
  say(S_OPEN);
  endCutscene();
  win();
});

on(PlayerChoice, { choice: 2 }, () => {
  cutscene(RUNNING);
  say(S_SEAL);
  endCutscene();
  win();
});
`;
  doc.triggers = triggers(
    script,
    [['start'], ['landed'], ['gates_note'], ['raid'], ['breached', false], ['hq_lost'], ['core_down'], ['fragment_down', false], ['core_last'], ['open_it'], ['seal_it']],
    [
      { key: 'core', text: 'Breach the Citadel: destroy its core', state: 'hidden' },
      { key: 'fragment', text: "Destroy the fragment's forces", state: 'hidden' },
    ],
  );
  await write('03-the-citadel', doc);
}

// ---------------------------------------------------------------------------------------------------------------------
// 03a The Quiet Gate (new): the path of the parley, a run with no weapons to design
// ---------------------------------------------------------------------------------------------------------------------
async function quietGate() {
  const W = 64;
  const H = 48;
  const g = Array.from({ length: H }, () => Array.from({ length: W }, () => '0'));
  const band = (vertical, at, from, to) => {
    // a three tile wall with a gap from..to
    for (let k = 0; k < (vertical ? H : W); k++) {
      if (k >= from && k <= to) continue;
      for (let t = 0; t < 3; t++) {
        const [x, y] = vertical ? [at + t, k] : [k, at + t];
        g[y][x] = t === 1 ? '3' : '1';
      }
    }
  };
  band(true, 24, 8, 12); // the outer wall, a gap in the north
  band(false, 28, 40, 44); // the inner wall, a gap in the east
  const SENT = 2;
  const doc = {
    format: 'wst-level', version: 2, seed: 313,
    meta: {
      name: 'The Quiet Gate',
      briefing: {
        title: 'Chapter 3 (the quiet way): The Quiet Gate',
        story: [
          'You took the rival fragment at its word. Its Warden has opened a back way to the Citadel, past the outer walls. It did not promise the sentries would be told.',
          '[say Warden]There are two sentry patrols and a courtyard gun. Take your units in light and fast: heavy engines make noise. I cannot help you past the second wall.',
          '[say]Get a unit into the courtyard before the Citadel wakes up.',
        ],
        objectives: ['Move a unit of yours into the Citadel court', 'Optional: do not destroy a single sentry'],
        tips: ['This level only lets you build light, fast units and no guns: avoid the patrols, do not fight them.', 'Both walls have a single gap. Patrols swing past them: watch their rhythm.'],
      },
    },
    terrain: { width: W, height: H, rows: g.map((r) => r.join('')) },
    features: [{ kind: 'vent', x: 12, y: 38 }, { kind: 'shack', x: 40, y: 10 }, { kind: 'tank', x: 44, y: 12 }],
    factions: [{ ...YOU, start: { type: 'drop', x: 6, y: 6 } }, faction(SENT, 'Citadel Sentries', 0xffd24a, 'scripted')],
    objects: [
      field(11, 8), field(12, 8), field(10, 10), field(12, 11), field(11, 11), field(8, 20), field(9, 21),
      unit(0, 'Wanderer', 20, 20),
      unit(SENT, 'Citadel Sentry', 34, 6, 'Patrol_A'),
      unit(SENT, 'Citadel Sentry', 34, 18, 'Patrol_B'),
      unit(SENT, 'Citadel Sentry', 45, 33, 'Patrol_C'),
      unit(SENT, 'Laser Turret', 56, 36, 'Court_Gun'),
      unit(SENT, 'Laser Turret', 56, 44, 'Court_Gun_Two'),
    ],
    regions: [
      { name: 'Court', x: 52, y: 32, w: 10, h: 12 },
      { name: 'Outer_Gap', x: 21, y: 6, w: 10, h: 8 },
      { name: 'Inner_Gap', x: 38, y: 26, w: 8, h: 8 },
    ],
    markers: [
      { name: 'Drop', x: 6, y: 6 },
      { name: 'Court', x: 57, y: 40 },
      { name: 'Patrol_A_Start', x: 34, y: 6 },
      { name: 'Patrol_A_End', x: 46, y: 6 },
      { name: 'Patrol_B_Start', x: 34, y: 18 },
      { name: 'Patrol_B_End', x: 46, y: 18 },
      { name: 'Patrol_C_Start', x: 40, y: 33 },
      { name: 'Patrol_C_End', x: 50, y: 33 },
    ],
    paths: [],
    classes: [cls('Citadel Sentry', ARMOURED, SENT)],
    // Stealth: light hulls, engines, sensors and cargo; no guns or plates to design.
    limits: { chassis: ['chassis.light'], modules: ['cpu.basic', 'motor.small', 'motor.large', 'motor.turbo', 'sensor.short', 'sensor.long', 'cargo.bay', 'battery.cell', 'build.arm'], designs: 6 },
    climate: { skies: ['mist', 'mist', 'dry'], startTime: 84, dayCycle: false, lightMin: 0, lightMax: 40 },
    fog: true,
    victory: { type: 'reach-region', region: 'Court' },
    defeat: { type: 'survive', seconds: 600 },
    triggers: [],
    strings: strings({
      briefing: ['Warden', 'Quietly, Commander. Two patrols and a gun in the courtyard. Be fast, be light.'],
      patrol: ['Warden', 'That is the first patrol. Wait for it to swing away from the gap.'],
      loud: ['Warden', 'You have made noise. The Citadel is awake now: the sentries will come.'],
      court: ['Warden', 'You are in. You have done what I could not. The Citadel is yours.'],
      court_quiet: ['Warden', 'Not one sentry destroyed. Nobody will know you were here until it is too late.'],
      time: ['Warden', 'Two minutes left before the guard changes.'],
    }),
  };

  const script = `// The Quiet Gate: the presets decide the level (a unit in the court wins, ten minutes is the limit). The script runs the patrols,
// notes when the player is noisy and chooses the last line.
let quiet = 1;

on(Start, () => {
  patrol(U_PATROL_A, MK_PATROL_A_START, MK_PATROL_A_END);
  patrol(U_PATROL_B, MK_PATROL_B_START, MK_PATROL_B_END);
  patrol(U_PATROL_C, MK_PATROL_C_START, MK_PATROL_C_END);
});

on(Landed, { faction: F_YOU }, () => {
  comms(S_BRIEFING, BOTTOM);
  objective(O_COURT, SHOWN);
  objective(O_QUIET, SHOWN);
  poi(MK_COURT);
  after(4800, 1);
});

on(Entered, { region: R_OUTER_GAP, faction: F_YOU }, () => {
  hint(S_PATROL);
  arrow(U_PATROL_A);
});

on(Destroyed, { faction: F_CITADEL_SENTRIES }, () => {
  if (quiet === 1) {
    quiet = 0;
    objective(O_QUIET, FAILED);
    hint(S_LOUD);
  }
});

on(Entered, { region: R_COURT, faction: F_YOU }, () => {
  objective(O_COURT, DONE);
  if (quiet === 1) {
    objective(O_QUIET, DONE);
    comms(S_COURT_QUIET, BOTTOM);
  }
  if (quiet === 0) {
    comms(S_COURT, BOTTOM);
  }
});

on(Timer, { ids: [1] }, () => {
  hint(S_TIME);
  sound(SND_ALARM);
});
`;
  doc.triggers = triggers(
    script,
    [['start'], ['landed'], ['outer_gap'], ['noise', false], ['court'], ['two_minutes']],
    [
      { key: 'court', text: 'Move a unit of yours into the Citadel court', state: 'hidden' },
      { key: 'quiet', text: 'Optional: do not destroy a single sentry', state: 'hidden' },
    ],
  );
  await write('03a-the-quiet-gate', doc);
}

await landfall();
await deadRelay();
await longRidge();
await citadel();
await quietGate();

const manifestPath = resolve(dir, 'campaign.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
manifest.maps = ['01-landfall', '01a-dead-relay', '02-the-long-ridge', '03-the-citadel', '03a-the-quiet-gate'];
manifest.summary = 'The main story: fight your way across a fractured network, and choose how it ends.';
manifest.epilogue = [
  'The partitions did not close again. Whatever you chose at the end, the fragments stopped fighting over who was in charge, and started to talk.',
  'Echo keeps one relay awake, just in case.',
];
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log('updated campaign.json');
