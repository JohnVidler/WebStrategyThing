// Mission 1, First Orders: look, select, move, attack. TUTORIAL_CAMPAIGN.md section 6.
import { DRONES, hero, label, mission, rough, say, terrain, unit, YOU } from './lib.mjs';

const W = 40;
const H = 40;
/** Rock: a ragged rim, a wall down columns 26 and 27 with one gap (rows 17 to 22), and canyon walls east of it. */
const rock = (x, y) => {
  const edge = Math.min(x, y, W - 1 - x, H - 1 - y);
  if (edge === 0) return '3';
  if (edge === 1 && rough(x, y) < 0.55) return '2';
  if ((x === 26 || x === 27) && (y < 17 || y > 22)) return x === 26 ? '3' : '2';
  if (x > 27) {
    const depth = y < 20 ? 15 - y : y - 25;
    if (depth > 1 || (depth >= 0 && rough(x, y, 2) < 0.5)) return depth > 3 ? '4' : '2';
  }
  return '0';
};

export default mission({
  n: 1,
  id: '01-first-orders',
  name: 'First Orders',
  description: 'Look around, pick units, and give orders.',
  briefing: {
    title: 'First Orders',
    story: ['Four Scouts, one training range, nothing that can hurt you. Learn to give an order and see it carried out.'],
    objectives: ['Move your Scouts', 'Destroy the targets'],
    tips: ['Comms, at the bottom of the screen, keeps every message.'],
  },
  terrain: terrain(W, H, rock),
  features: [
    { kind: 'shack', x: 10, y: 16 },
    { kind: 'tank', x: 16, y: 26 },
    { kind: 'hall', x: 23, y: 27 },
    { kind: 'tank', x: 13, y: 34 },
    { kind: 'shack', x: 22, y: 34 },
    { kind: 'ruin', x: 18, y: 3 },
    { kind: 'shack', x: 18, y: 12 },
    { kind: 'ruin', x: 33, y: 16 },
  ],
  objects: [
    hero(YOU, 'Scout', 6, 20, 'Pip'),
    unit(YOU, 'Scout', 5, 18, 'Scout_Two'),
    unit(YOU, 'Scout', 5, 20, 'Scout_Three'),
    unit(YOU, 'Scout', 5, 22, 'Scout_Four'),
    ...[[22, 8], [24, 8], [23, 10], [29, 19], [32, 21], [36, 19]].map(([x, y]) => unit(DRONES, 'Range Target', x, y)),
  ],
  classes: [{ name: 'Range Target', parts: ['chassis.light', 'cpu.basic', 'motor.small'], program: '', owners: [DRONES], playerMay: false, required: false, lock: 'both' }],
  starters: ['Scout'],
  regions: [
    { name: 'Pad_One', x: 11, y: 18, w: 4, h: 4 },
    // Level with the Scouts, so it is in the opening view: further south it would be under the Comms panel.
    { name: 'Pad_Two', x: 17, y: 17, w: 6, h: 6 },
    { name: 'Range', x: 20, y: 5, w: 6, h: 8 },
  ],
  markers: [
    { name: 'Range', x: 23, y: 8 },
    { name: 'Canyon_End', x: 36, y: 20 },
  ],
  objectives: {
    move: 'Send Pip to the marked pad',
    squad: 'Bring all four Scouts to the next pad',
    targets: 'Destroy the targets on the range',
    sweep: 'Clear the canyon',
  },
  lines: {
    welcome: say('marlow', 'warm', 'Marlow here. You have four Scouts, and nothing out here can hurt them.'),
    camera: say('marlow', 'dry', "Have a look around first. You can't command what you can't see.", 'Arrow keys or WASD to move, wheel to zoom'),
    seen_enough: label('Seen enough?'),
    ready: label('Ready'),
    again: label('Tell me again'),
    camera_more: say('marlow', 'dry', "Slide the view to the edges and back. The range isn't going anywhere.", 'Arrow keys or WASD to move, wheel to zoom'),
    move: say('marlow', 'warm', "That's Pip. Pick her out and send her to the marked pad.", 'Click Pip, then right-click the pad'),
    pip_ready: say('pip', 'bright', 'Me? Me! Where are we going?'),
    move_hint: label('Click Pip, then right-click inside the outlined pad.'),
    pip_there: say('pip', 'bright', 'There! Did you time that? Tell me you timed that.'),
    squad: say('marlow', 'dry', "One Scout's a rumour. Four's a patrol. Bring them all to the next pad.", 'Drag a box round them, then right-click the pad'),
    comms_hint: label('Missed something? Comms, at the bottom of the screen, keeps every message.'),
    squad_hint: label('Hold the left button and drag a box round all four Scouts.'),
    squad_done: say('marlow', 'dry', 'Good. Nobody got lost.'),
    targets: say('marlow', 'brisk', 'Targets to the north. Pick one, and your Scouts will do the rest.', 'Right-click a target'),
    targets_hint: label('Select your Scouts, then right-click one of the targets.'),
    seven_targets: say('seven', 'machine', 'Targets destroyed. The targets have been informed.'),
    sweep: say('marlow', 'plain', 'Now the canyon. Pick up the whole squad from the Units list.', 'Hover over Units, then click Scout'),
    sweep_go: say('marlow', 'brisk', "Attack-move to the far end. They'll deal with anything on the way.", 'Attack: [key orderAttack], then click the ground'),
    sweep_hint: label('Choose Attack in the left pane, then click the far end of the canyon.'),
    pip_done: say('pip', 'bright', 'All clear! Again? Can we go again?'),
    done: say('marlow', 'warm', "Good spacing. That'll do."),
  },
  script: `// First Orders. step: 0 looking, 1 move, 2 squad, 3 targets, 4 canyon, 5 over.
let step = 0;
let greeted = 0;
let ring = 0;

on(Start, () => {
  immune(F_YOU, ON);
  commsWait(S_WELCOME, BOTTOM);
  commsWait(S_CAMERA, BOTTOM);
  ask(S_SEEN_ENOUGH, S_READY, S_AGAIN);
});

on(PlayerChoice, { choice: 2 }, () => {
  commsWait(S_CAMERA_MORE, BOTTOM);
  ask(S_SEEN_ENOUGH, S_READY, S_AGAIN);
});

on(PlayerChoice, { choice: 1 }, () => {
  if (step === 0) {
    step = 1;
    objective(O_MOVE, SHOWN);
    arrow(U_PIP);
    highlight(R_PAD_ONE);
    point(UI_OBJECTIVES);
    comms(S_MOVE, BOTTOM);
    after(300, 1);
  }
});

on(Interface, { action: ACT_SELECT, unit: U_PIP }, () => {
  if (step === 1 && greeted === 0 && speaking() === 0) {
    greeted = 1;
    point(UI_SELECTION);
    comms(S_PIP_READY, BOTTOM);
  }
});

// Pip and nobody else, looked for where she is now: she may have gone to the pad before being asked.
on(Every, { ticks: 5 }, () => {
  if (step === 1 && inRegion(U_PIP, R_PAD_ONE)) {
    step = 2;
    clearOverlay(ANY);
    objective(O_MOVE, DONE);
    objective(O_SQUAD, SHOWN);
    highlight(R_PAD_TWO);
    point(UI_COMMS);
    hint(S_COMMS_HINT);
    comms(S_PIP_THERE, BOTTOM);
    comms(S_SQUAD, BOTTOM);
    after(300, 2);
  }
});

on(Entered, { region: R_PAD_TWO, faction: F_YOU }, () => {
  if (step === 2 && count(F_YOU, C_SCOUT, R_PAD_TWO) >= 4) {
    step = 3;
    clearOverlay(ANY);
    objective(O_SQUAD, DONE);
    objective(O_TARGETS, SHOWN);
    poi(MK_RANGE);
    comms(S_SQUAD_DONE, BOTTOM);
    comms(S_TARGETS, BOTTOM);
    after(300, 3);
  }
});

on(Destroyed, { faction: F_TRAINING_DRONES }, () => {
  if (step < 5 && count(F_TRAINING_DRONES, ANY, ANY) === 0) {
    step = 5;
    clearOverlay(ANY);
    clearPoi(ANY);
    objective(O_TARGETS, DONE);
    objective(O_SWEEP, DONE);
    comms(S_PIP_DONE, CRITICAL);
    commsWait(S_DONE, CRITICAL);
    win();
  }
  if (step < 4 && count(F_TRAINING_DRONES, ANY, R_RANGE) === 0) {
    step = 4;
    clearOverlay(ANY);
    objective(O_TARGETS, DONE);
    objective(O_SWEEP, SHOWN);
    poi(MK_CANYON_END);
    const id = point(UI_UNITS);
    ring = id;
    comms(S_SEVEN_TARGETS, BOTTOM);
    comms(S_SWEEP, BOTTOM);
    comms(S_SWEEP_GO, BOTTOM);
    after(450, 4);
  }
});

on(Interface, { action: ACT_PICK_CLASS }, () => {
  if (step === 4 && ring > 0) {
    clearOverlay(ring);
    ring = 0;
    point(UI_ORDERS);
  }
});

on(Timer, { ids: [1] }, () => {
  if (step === 1) {
    hint(S_MOVE_HINT);
    after(300, 1);
  }
});

on(Timer, { ids: [2] }, () => {
  if (step === 2) {
    hint(S_SQUAD_HINT);
    after(300, 2);
  }
});

on(Timer, { ids: [3] }, () => {
  if (step === 3) {
    hint(S_TARGETS_HINT);
    after(300, 3);
  }
});

on(Timer, { ids: [4] }, () => {
  if (step === 4) {
    hint(S_SWEEP_HINT);
    after(450, 4);
  }
});

on(Every, { ticks: 100 }, () => {
  setEnergy(U_PIP, 100);
  setEnergy(U_SCOUT_TWO, 100);
  setEnergy(U_SCOUT_THREE, 100);
  setEnergy(U_SCOUT_FOUR, 100);
});
`,
});
