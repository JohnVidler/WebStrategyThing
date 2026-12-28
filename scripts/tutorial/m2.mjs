// Mission 2, Groundwork: matter. TUTORIAL_CAMPAIGN.md section 6.
import { field, hero, label, mission, rough, say, terrain, unit, YOU } from './lib.mjs';

const W = 48;
const H = 48;
/** Rock: a ragged rim, a low ridge (columns 22 and 23) with a wide pass at rows 8 to 19, and a few outcrops. */
const rock = (x, y) => {
  const edge = Math.min(x, y, W - 1 - x, H - 1 - y);
  if (edge === 0) return '3';
  if (edge === 1 && rough(x, y) < 0.55) return '2';
  if ((x === 22 || x === 23) && (y < 8 || y > 19) && y < 34) return x === 22 ? '2' : '3';
  if ((x === 21 || x === 24) && (y < 6 || y > 21) && y < 32 && rough(x, y, 3) < 0.45) return '2';
  // Outcrops, ragged: [centre x, centre y, radius, height].
  for (const [cx, cy, r, h] of [[41, 5, 4, 3], [39, 23, 3, 2], [32, 33, 4, 2], [13, 30, 3, 3], [5, 39, 4, 2], [41, 40, 5, 4], [24, 42, 3, 2]]) {
    if (Math.hypot(x - cx, y - cy) < r - 1 + rough(x, y, 4) * 2) return String(h);
  }
  return '0';
};

export default mission({
  n: 2,
  id: '02-groundwork',
  name: 'Groundwork',
  description: 'Harvest matter, store it, and get more of it.',
  briefing: {
    title: 'Groundwork',
    story: ["Everything you'll ever build is made of matter. Get some flowing."],
    objectives: ['Build more Harvesters', 'Put a silo by the rich field'],
    tips: ['Comms, at the bottom of the screen, keeps every message.'],
  },
  terrain: terrain(W, H, rock),
  features: [
    { kind: 'shack', x: 3, y: 12 },
    { kind: 'tank', x: 4, y: 3 },
    { kind: 'ruin', x: 17, y: 3 },
    { kind: 'hall', x: 17, y: 20 },
    { kind: 'ruin', x: 38, y: 14 },
    { kind: 'tank', x: 36, y: 19 },
    { kind: 'shack', x: 8, y: 22 },
    { kind: 'ruin', x: 27, y: 25 },
  ],
  matter: 700,
  climate: { skies: ['dry'], dayCycle: false, startTime: 42, windMin: 40, windMax: 60 },
  objects: [
    unit(YOU, 'HQ', 6, 6, 'HQ'),
    unit(YOU, 'Solar Array', 9, 6),
    // A full store near home would send loads, and then Harvesters, east by themselves, doing the last steps for the player.
    unit(YOU, 'Resource Silo', 4, 6),
    // Energy is mission 3's lesson: a pad keeps the units from running flat in the meantime.
    unit(YOU, 'Charging Pad', 6, 5),
    // The ready-made line east: the last one stands well short of the pass's far side, so the rich field is still unseen.
    unit(YOU, 'Power Pylon', 13, 9),
    unit(YOU, 'Power Pylon', 19, 12),
    unit(YOU, 'Harvester', 9, 9, 'Harvester_One'),
    hero(YOU, 'Builder', 7, 10, 'Tully'),
    // Four home patches: with `fieldsToChooseFrom: 4` no Harvester sets off for the far field by itself.
    field(13, 4, 750),
    field(15, 6, 750),
    field(13, 12, 750),
    field(11, 14, 750),
    field(29, 10, 3000),
    field(31, 10, 3000),
    field(30, 12, 3000),
    field(32, 13, 3000),
    field(29, 14, 3000),
    field(31, 15, 3000),
  ],
  starters: ['HQ', 'Harvester', 'Builder', 'Resource Silo'],
  // Every silo site in here is within a pylon's reach of the line.
  regions: [{ name: 'East_Field', x: 25, y: 7, w: 9, h: 11 }],
  markers: [{ name: 'East_Field', x: 30, y: 12 }],
  objectives: {
    grow: 'Have three Harvesters',
    look: 'Send Tully to the eastern field',
    silo: 'Build a Resource Silo beside the rich field',
    reassign: 'Move a Harvester to the rich field',
    bank: 'Harvest 1500 matter in all',
  },
  lines: {
    welcome: say('marlow', 'plain', 'Everything out here is built from matter, and matter comes out of the ground.'),
    harvester: say('marlow', 'plain', "This is a Harvester. It digs matter out of those fields and carries it home to your silo."),
    matter_tile: say('marlow', 'plain', "Your matter is at the top. Hover over it to see where it's kept."),
    first_load: say('marlow', 'dry', 'Fill, unload, repeat. It knows its job, so let it work.'),
    grow: say('marlow', 'dry', "One Harvester isn't enough. Your HQ builds them, so select it and queue two more.", 'Click the HQ, open Build Units, then click Harvester twice'),
    grow_hint: label('Click the HQ. Harvester is under Build Units in the left pane.'),
    grow_done: say('marlow', 'dry', "Three. Now we're getting somewhere."),
    builder: say('marlow', 'plain', "Now, meet Tully... your Builder. Every building you'll ever own gets put up by a Builder."),
    look: say('marlow', 'plain', "There's a richer field to the east. We only build where we can see, so send Tully.", 'Click Tully, then right-click the field'),
    tully_go: say('tully', 'gentle', "On my way. I'll bring a level."),
    look_hint: label('Tully is the Builder near your HQ.'),
    tully_there: say('tully', 'gentle', 'Good ground. Barely needs flattening.'),
    silo: say('marlow', 'plain', "A silo stores what your Harvesters bring in. Have Tully put one beside that field.", 'Select Tully, pick Resource Silo in the left pane, then click the ground: green fits, red does not'),
    silo_hint: label('Select Tully, choose Resource Silo, and click a green spot inside the outline.'),
    top_up: say('marlow', 'dry', "You're short. Take this, and don't tell the quartermaster."),
    tully_silo: say('tully', 'gentle', 'Straight, level and full of room. Lovely.'),
    reassign: say('marlow', 'plain', 'Shorter trip, more matter. Send a Harvester to the rich field.', 'Click a Harvester, then right-click the field'),
    reassign_hint: label('Right-click the field itself, not the ground beside it.'),
    reassign_done: say('marlow', 'dry', "That's the whole trick. Close fields, close silos."),
    bank: say('marlow', 'plain', "Now watch the total climb. If it turns red, you're spending faster than you earn."),
    tully_done: say('tully', 'gentle', "Listen to that. Silo's filling."),
    done: say('marlow', 'warm', "That's an economy. Everything else you build stands on it."),
  },
  script: `// Groundwork. step: 1 watching, 2 grow, 3 look, 4 silo, 5 reassign, 6 bank, 7 over.
// Each thing done is noted whenever it happens; the steps then skip what is already done.
let step = 1;
let intro = 0;
let loaded = 0;
let grown = 0;
let seen = 0;
let built = 0;
let sent = 0;
let banked = 0;
let idle = 0;
let low = 0;
let ring = 0;
let move = 0;

on(Start, () => {
  immune(F_YOU, ON);
  commsWait(S_WELCOME, BOTTOM);
  // Each thing is pointed at as it is introduced; a player who is already ahead cuts this short.
  if (step === 1) {
    arrow(U_HARVESTER_ONE);
    commsWait(S_HARVESTER, BOTTOM);
  }
  if (step === 1) {
    const id = point(UI_MATTER);
    ring = id;
    commsWait(S_MATTER_TILE, BOTTOM);
  }
  intro = 1;
});

on(Held, { faction: F_YOU, what: HARVESTED, atLeast: 40 }, () => {
  loaded = 1;
});

on(Held, { faction: F_YOU, what: HARVESTED, atLeast: 1500 }, () => {
  // Not ticked off here: one Harvester gets there by itself in the end. The objective is done when its step comes.
  banked = 1;
});

on(Interface, { action: ACT_OPEN, part: UI_MATTER }, () => {
  if (ring > 0) {
    clearOverlay(ring);
    ring = 0;
  }
});

on(Every, { ticks: 5 }, () => {
  if (step < 7) {
    move = 0;
    if (grown === 0 && count(F_YOU, C_HARVESTER, ANY) >= 3) {
      grown = 1;
      objective(O_GROW, DONE);
      comms(S_GROW_DONE, BOTTOM);
    }
    // Tully has to make the trip; another Builder only counts once Tully is gone.
    if (seen === 0 && step >= 3 && (inRegion(U_TULLY, R_EAST_FIELD) || (!alive(U_TULLY) && count(F_YOU, C_BUILDER, R_EAST_FIELD) > 0))) {
      seen = 1;
      objective(O_LOOK, DONE);
      if (inRegion(U_TULLY, R_EAST_FIELD) && count(F_YOU, C_RESOURCE_SILO, R_EAST_FIELD) === 0) {
        comms(S_TULLY_THERE, BOTTOM);
      }
    }
    if (built === 0 && count(F_YOU, C_RESOURCE_SILO, R_EAST_FIELD) > 0) {
      built = 1;
      seen = 1;
      objective(O_LOOK, DONE);
      objective(O_SILO, DONE);
      if (alive(U_TULLY)) {
        comms(S_TULLY_SILO, BOTTOM);
      }
    }
    if (sent === 0 && count(F_YOU, C_HARVESTER, R_EAST_FIELD) > 0) {
      sent = 1;
      objective(O_REASSIGN, DONE);
      comms(S_REASSIGN_DONE, BOTTOM);
    }

    if (step === 1 && (grown === 1 || built === 1 || sent === 1)) {
      move = 1;
    }
    if (step === 1 && loaded === 1 && intro === 1 && speaking() === 0) {
      comms(S_FIRST_LOAD, BOTTOM);
      move = 1;
    }
    if ((step === 2 && grown === 1) || (step === 3 && seen === 1) || (step === 4 && built === 1) || (step === 5 && sent === 1) || (step === 6 && banked === 1)) {
      move = 1;
    }

    if (move === 1) {
      clearOverlay(ANY);
      clearPoi(ANY);
      ring = 0;
      idle = 0;
      if (step === 6) {
        objective(O_BANK, DONE);
      }
      if (grown === 0) {
        step = 2;
        objective(O_GROW, SHOWN);
        arrow(U_HQ);
        point(UI_BUILD);
        comms(S_GROW, BOTTOM);
      } else if (seen === 0 && built === 0) {
        step = 3;
        objective(O_LOOK, SHOWN);
        poi(MK_EAST_FIELD);
        highlight(R_EAST_FIELD);
        if (alive(U_TULLY)) {
          arrow(U_TULLY);
          comms(S_BUILDER, BOTTOM);
        }
        comms(S_LOOK, BOTTOM);
        if (alive(U_TULLY)) {
          comms(S_TULLY_GO, BOTTOM);
        }
      } else if (built === 0) {
        step = 4;
        objective(O_SILO, SHOWN);
        highlight(R_EAST_FIELD);
        point(UI_BUILD);
        comms(S_SILO, BOTTOM);
      } else if (sent === 0) {
        step = 5;
        objective(O_REASSIGN, SHOWN);
        highlight(R_EAST_FIELD);
        point(UI_SELECTION);
        comms(S_REASSIGN, BOTTOM);
      } else if (banked === 0) {
        step = 6;
        objective(O_BANK, SHOWN);
        point(UI_MATTER);
        comms(S_BANK, BOTTOM);
      } else {
        step = 7;
        objective(O_BANK, DONE);
        if (alive(U_TULLY)) {
          comms(S_TULLY_DONE, CRITICAL);
        }
        commsWait(S_DONE, CRITICAL);
        win();
      }
    }

    if (step >= 2 && step <= 5) {
      idle = idle + 5;
      if (step === 2 && idle >= 400) {
        hint(S_GROW_HINT);
        idle = 0;
      }
      if (step === 3 && idle >= 400) {
        hint(S_LOOK_HINT);
        idle = 0;
      }
      if (step === 4 && idle >= 450) {
        hint(S_SILO_HINT);
        idle = 0;
      }
      if (step === 5 && idle >= 200) {
        hint(S_REASSIGN_HINT);
        idle = 0;
      }
    }

    // Wasted matter must not stall the silo: top the pool up after a minute too poor for one.
    if (step < 7 && built === 0 && pool(F_YOU) < 420) {
      low = low + 5;
      if (low >= 600) {
        low = 0;
        give(F_YOU, 200);
        comms(S_TOP_UP, BOTTOM);
      }
    } else {
      low = 0;
    }
  }
});
`,
});
