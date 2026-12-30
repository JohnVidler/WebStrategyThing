/**
 * The briefing rooms' review page (`briefing.html`, development only: it is not one of the build's pages). Pick a room, step
 * through the speeches, call in another screen, or hurry the clock to see the ring turn and the pods come and go.
 * `scripts/page-shot.mjs` prints the stills listed in SHOTS. The cast and their words are stand-ins.
 */
import { setReduceMotion } from '../settings';
import { LAYOUTS, type LayoutName } from './layouts';
import { BAY_ROUND_S, RING_TURN_S } from './roomScene';
import { BriefingStage } from './stage';

declare global {
  interface Window {
    __ready?: boolean;
    __error?: string;
    __shots?: readonly string[];
    __show?: (name: string) => Promise<void>;
    __stage?: () => BriefingStage | undefined;
  }
}

const CAST = [['Deck Marshal', 'Operations'], ['Echo', 'Relay 7'], ['Flight Chief', 'Cradle 24'], ['Warden', 'Intercept'], ['Quartermaster', 'Stores']] as const;
const SPEECHES: readonly (readonly [string, readonly string[]])[] = [
  ['Deck Marshal', ['Commander, this is the shape of it. One pod, one headquarters, and a basin nobody has held for longer than a week. We cannot send you a second pod until the ridge is ours.', 'So you go in light, you put harvesters on the nearest field, and you build. The fragment will come to you. Let it find walls when it does.']],
  ['Echo', ['I am Echo, a relay that stayed awake. I have watched this basin since the partitions closed, and I can tell you what the survey cannot: the ground is open, the fields are rich, and the fragment that holds them already knows you are coming.', 'Dig in before it finishes counting you. I will tell you what I can, for as long as my mast stands.']],
  ['Flight Chief', ['Pod twenty-four is fuelled and hanging. She has made this trip twice, and she has the scorch marks to prove it, but the clamps are good and the thrusters are better.', 'You will feel four hard knocks on the way down. That is normal. If you feel a fifth, hold on to something.']],
  ['Warden', ['You are loud for something so small. I have listened to your ship argue with itself since it made orbit, and I have already heard this plan.', 'Come down, then. The basin has buried better machines than yours.']],
  ['', ['The channel closes. The deck lights go to red, and somewhere below your feet the cradle clamps begin to let go.']],
];
const html = (markup: string): Node => document.createRange().createContextualFragment(markup);
const OBJECTIVES = '<h3>Objectives</h3><ul><li>Field three harvesters and raise a structure of your own</li><li>Defeat the local fragment’s forces</li><li class="optional">Optional: investigate the dead relay north of the middle</li></ul>';
const TIP = '<p class="tip">Power links carry energy between your buildings; keep your base connected.</p>';
const BUTTONS = '<div class="row"><button>Replay briefing</button><button>Skip mission</button></div>';

let stage: BriefingStage | undefined;
let speech = 0;

async function show(name: LayoutName, first = 0, instant = false): Promise<BriefingStage> {
  stage?.close();
  const next = (stage = new BriefingStage(name));
  const { screens, objectives, actions } = next.layout;
  document.body.prepend(next.el);
  screens.forEach((place, i) => next.screen(CAST[i][0], place, { note: CAST[i][1] }));
  next.panel('objectives', objectives, html(actions ? OBJECTIVES + TIP : `${OBJECTIVES}<div class="row"><button class="primary">Begin mission</button><button>Replay</button><button>Skip</button></div>`));
  if (actions) next.panel('actions', actions, html(`<button class="primary">Begin mission</button>${BUTTONS}`));
  const head = document.createElement('div');
  head.className = 'brief-head';
  head.append(html('<button>← Digital Chaos</button><b>Chapter 1: Landfall</b><span>Level 1 of 5</span>'));
  next.el.querySelector('.brief-stage')!.append(head);
  speech = first;
  next.say(...SPEECHES[speech], { instant });
  await next.open();
  return next;
}

/** Stills: a layout, the seconds into the briefing and who is speaking. */
const SHOTS: Record<string, readonly [LayoutName, number, number]> = {
  command: ['command', 0, 1], commandFive: ['commandFive', 0, 3],
  ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map((i) => [`ring${i}`, ['ring', (i / 8) * RING_TURN_S, 0]])),
  ...Object.fromEntries(([['Docked', 5], ['Leaving', 18], ['Clear', 21], ['Burning', 22.5], ['Descending', 24], ['Dropping', 26], ['Falling', 28], ['Sinking', 35], ['Going', 37.5], ['Away', BAY_ROUND_S / 2]] as const).map(([name, seconds]) => [`bay${name}`, ['bay', seconds, 2]])),
};

/** `?time`: how long each room takes to draw, every frame waited for, printed on the page. */
async function time(): Promise<void> {
  const lines = [navigator.userAgent];
  for (const name of ['ring', 'bay'] as const) {
    const began = performance.now(), shown = await show(name, 0, true);
    const gl = shown.el.querySelector('canvas')!.getContext('webgl2')!, pixel = new Uint8Array(4), took: number[] = [];
    const done = (): void => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    done();
    const ready = performance.now() - began;
    for (let i = 0; i < 120; i++) {
      shown.seconds = i * 2;
      const from = performance.now();
      shown.draw();
      done();
      took.push(performance.now() - from);
    }
    took.sort((a, b) => a - b);
    lines.push(`${name}: ready in ${ready.toFixed(0)} ms, a frame ${took[60].toFixed(1)} ms, one in twenty over ${took[114].toFixed(1)} ms`);
  }
  document.body.replaceChildren(Object.assign(document.createElement('pre'), { textContent: lines.join('\n'), style: 'font: 22px monospace; padding: 40px; white-space: pre-wrap' }));
  console.log(lines.join('\n'));
  window.__ready = true;
}

async function start(): Promise<void> {
  const q = new URLSearchParams(location.search);
  await document.fonts.load('18px Electrolize');
  if (q.has('shots')) {
    if (q.has('still')) setReduceMotion(true); // the printing browser's own setting
    const only = q.get('shots');
    window.__shots = Object.keys(SHOTS).filter((name) => !only || name.startsWith(only));
    let shown = '';
    window.__show = async (name) => {
      const [layout, seconds, who] = SHOTS[name];
      if (shown !== layout) await show(layout, who, true);
      shown = layout;
      stage!.seconds = seconds;
      stage!.el.querySelector<HTMLElement>('.brief-stage')!.hidden = q.has('bare');
      stage!.draw();
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    };
    window.__ready = true;
    return;
  }
  if (q.has('time')) return time();
  const bar = document.createElement('div');
  bar.id = 'bar';
  const pick = document.createElement('select');
  for (const name of Object.keys(LAYOUTS)) pick.add(new Option(name, name));
  const button = (text: string, press: () => void): void => {
    const b = document.createElement('button');
    b.textContent = text;
    b.onclick = press;
    bar.append(b);
  };
  const open = async (): Promise<void> => (await show(pick.value as LayoutName)).play();
  pick.value = q.get('room') ?? 'ring';
  pick.onchange = () => void open();
  bar.append('Dev', pick);
  button('Next speech', () => stage?.say(...SPEECHES[(speech = (speech + 1) % SPEECHES.length)]));
  button('Swing in a fifth', () => {
    if (!stage || stage.layout.room !== 'command') return;
    LAYOUTS.commandFive.screens.forEach((place, i) => stage!.screen(CAST[i][0], place, { note: CAST[i][1], swing: true }));
  });
  button('On 10 s', () => { if (stage) { stage.seconds += 10; stage.draw(); } });
  button('Speed ×1/×12', () => { if (stage) stage.speed = stage.speed === 1 ? 12 : 1; });
  document.body.append(bar);
  window.__stage = () => stage;
  await open();
  window.__ready = true;
}
start().catch((err: unknown) => (window.__error = String((err as Error).stack ?? err)));
