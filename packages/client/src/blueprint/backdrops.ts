/**
 * Wide (16:9) blueprints that go behind the loading screen (`../connecting.ts`): the same drawings as the sheets, with few words,
 * nothing that matters behind the box in the middle, and edges that can be cropped on a wider or taller window.
 */
import { COLOSSUS_CLASS, HARVESTER_CLASS, HOWITZER_CLASS, ROCKET_CLASS, SCOUT_CLASS, SKIMMER_CLASS, TANK_CLASS, WALKER_CLASS } from '@wst/engine';
import { buildUnitModel } from '../gfx/units';
import { STRIDE, type Point } from '../mothership/builder';
import { CABIN, FIRST, PITCH, buildMothership } from '../mothership/model';
import { BAY_CABIN, HULL_LENGTH_M, METRES } from '../mothership/plan';
import { buildDropPod } from '../mothership/pod';
import { SPIN_X, buildSpinner } from '../mothership/spinner';
import { FAINT, LINE, PAPER, pens, printer, type Part, type Print, type View } from './print';
import { UNIT, UNITS, partsOf } from './unitSheet';

/** The page is drawn as if it were 1920 x 1080, and printed at 2560 x 1440. */
const W = 1920, H = 1080, FINE = 4 / 3;

const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v: Point): Point => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };
const dot = (a: Point, b: Point): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Something to draw: its meshes, its printer and how many metres one of its units is. */
interface Subject { readonly parts: readonly Part[]; readonly print: Print; readonly metres: number }
type Way = readonly [ahead: Point, up?: Point];
const TOP: Way = [[0, 0, -1], [0, -1, 0]], UNDER: Way = [[0, 0, 1], [0, 1, 0]], SIDE: Way = [[0, -1, 0]], FRONT: Way = [[-1, 0, 0]];
/** From above one corner of its front: facing right, and facing left. */
const FACING_RIGHT: Way = [[-0.72, -1, -0.62]], FACING_LEFT: Way = [[-0.72, 1, -0.62]];

/** The view that just holds all of `parts`, looking `ahead`. */
function fit(parts: readonly Part[], [ahead, up]: Way): View {
  const a = unit(ahead), right = up ? cross(up, a) : unit(cross([0, 0, 1], a)), u = up ?? cross(a, right), axes = [right, u, a];
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (const { vertices, count, at = [0, 0, 0], roll = 0 } of parts) {
    const view = new DataView(vertices.buffer, vertices.byteOffset, vertices.byteLength), c = Math.cos(roll), s = Math.sin(roll);
    for (let i = 0; i < count; i++) {
      const [x, y, z] = [0, 4, 8].map((k) => view.getFloat32(i * STRIDE + k, true)), p: Point = [x + at[0], y * c - z * s + at[1], y * s + z * c + at[2]];
      axes.forEach((axis, k) => { const v = dot(p, axis); low[k] = Math.min(low[k], v); high[k] = Math.max(high[k], v); });
    }
  }
  const mid = axes.map((_, k) => (low[k] + high[k]) / 2);
  const middle = [0, 1, 2].map((i) => axes[0][i] * mid[0] + axes[1][i] * mid[1] + axes[2][i] * mid[2]) as unknown as Point;
  return { ahead: a, right, up: u, middle, half: [((high[0] - low[0]) / 2) * 1.02, ((high[1] - low[1]) / 2) * 1.02] };
}

const subjects = new Map<string, Subject>();
function subject(name: string, make: () => { parts: readonly Part[]; step: number; metres: number }): Subject {
  let found = subjects.get(name);
  if (!found) {
    const { parts, step, metres } = make();
    subjects.set(name, (found = { parts, print: printer(parts, step), metres }));
  }
  return found;
}
const theShip = (): Subject => subject('ship', () => ({ parts: [buildMothership({ closed: true }), { ...buildSpinner(), roll: Math.PI / 2 }], step: 10, metres: METRES }));
const thePod = (): Subject => subject('pod', () => ({ parts: [buildDropPod({ number: BAY_CABIN.outer, closed: true, detail: true })], step: 2.5, metres: METRES }));
type UnitClass = (typeof UNITS)[number];
const theUnit = (c: UnitClass): Subject => subject(c.name, () => ({ parts: partsOf(buildUnitModel(c.parts)), step: 0.7 * (1 + c.parts.length / 8), metres: UNIT }));

function page(c: CanvasRenderingContext2D) {
  c.setTransform(FINE, 0, 0, FINE, 0, 0);
  c.fillStyle = PAPER;
  c.fillRect(0, 0, W, H);
  for (let i = -20; i <= 20; i++) {
    c.strokeStyle = `rgba(120, 170, 230, ${i % 4 ? 0.07 : 0.14})`;
    c.lineWidth = i % 4 ? 0.75 : 1.5;
    for (const [a, b, d, e] of [[W / 2 + i * 50, 0, W / 2 + i * 50, H], [0, H / 2 + i * 50, W, H / 2 + i * 50]]) { c.beginPath(); c.moveTo(a, b); c.lineTo(d, e); c.stroke(); }
  }
  const { text, measure } = pens(c);
  /** Draws a view with its middle at a point, `scale` px to a unit. */
  const put = (s: Subject, view: View, x: number, y: number, scale: number): void => {
    const p = s.print(view, scale * FINE);
    c.drawImage(p, x - p.width / FINE / 2, y - p.height / FINE / 2, p.width / FINE, p.height / FINE);
  };
  /** Draws it as large as a box allows; gives back the scale. */
  const into = (s: Subject, way: Way, x: number, y: number, w: number, h: number): { view: View; scale: number } => {
    const view = fit(s.parts, way), scale = Math.min(w / view.half[0], h / view.half[1]) / 2;
    put(s, view, x, y, scale);
    return { view, scale };
  };
  /** The same, with its length marked under it. */
  const sized = (s: Subject, way: Way, x: number, y: number, w: number, h: number): void => {
    const { view, scale } = into(s, way, x, y, w, h), half = (view.half[0] / 1.02) * scale, low = y + view.half[1] * scale + 30;
    measure(x - half, low, x + half, low, `${(half * 2 / scale * s.metres).toFixed(1)} m`);
  };
  const title = (name: string, note: string, right = false): void => {
    const x = right ? W - 110 : 110;
    text(name.toUpperCase(), x, 940, 44, LINE, right ? 'right' : 'left');
    text(note, x, 984, 21, FAINT, right ? 'right' : 'left');
  };
  return { c, text, measure, put, into, sized, title };
}
type Page = ReturnType<typeof page>;

/** Two units, one on each side of the box, turned towards each other. */
const pair = (a: UnitClass, b: UnitClass) => ({ into, sized, title }: Page): void => {
  ([[a, 350, FACING_RIGHT], [b, W - 350, FACING_LEFT]] as const).forEach(([c, x, way], i) => {
    const s = theUnit(c);
    into(s, way, x, 330, 480, 450);
    sized(s, SIDE, x, 725, 330, 220);
    title(c.name, 'Side and three-quarter view', i === 1);
  });
};

const PICTURES: Record<string, (p: Page) => void> = {
  ship({ into, measure, title }) {
    const s = theShip(), { view, scale } = into(s, TOP, W / 2, 210, 1560, 400), half = (view.half[0] / 1.02) * scale;
    into(s, SIDE, W / 2, 775, half * 2 * 1.02, 400);
    measure(W / 2 - half, 882, W / 2 + half, 882, `${Math.round(HULL_LENGTH_M)} m`);
    title('Mothership', 'General arrangement');
  },
  approach({ into, title }) {
    into(theShip(), [[-0.8, -1, -0.75]], W / 2, 500, 1780, 940);
    title('Mothership', 'From the starboard bow');
  },
  sections({ put, title }) {
    const s = theShip(), across = { ahead: [1, 0, 0], right: [0, 1, 0], up: [0, 0, 1] } as const;
    put(s, { ...across, middle: [SPIN_X - 30, 0, 0], half: [610, 500], slab: [0, 200] }, 350, 480, 0.59);
    put(s, { ...across, middle: [FIRST + CABIN.station * PITCH, 0, 60], half: [600, 300], slab: [0, 175] }, W - 370, 480, 0.58);
    title('Spin habitat', 'Section through the ring');
    title('Pod bay', 'Section through the control cabin', true);
  },
  pod({ into, sized, title }) {
    const s = thePod();
    into(s, FACING_RIGHT, 350, 380, 540, 520);
    sized(s, SIDE, 350, 765, 330, 180);
    into(s, TOP, W - 350, 240, 440, 280);
    into(s, UNDER, W - 350, 540, 440, 280);
    into(s, FRONT, W - 350, 800, 300, 190);
    title('Drop pod', 'One headquarters, slung underneath');
  },
  scouting: pair(SCOUT_CLASS, HARVESTER_CLASS),
  armour: pair(TANK_CLASS, HOWITZER_CLASS),
  walkers: pair(WALKER_CLASS, COLOSSUS_CLASS),
  trucks: pair(SKIMMER_CLASS, ROCKET_CLASS),
  parade({ c, into, put, text }) {
    // Everything on one line of ground at one scale, and each from above over it.
    const all = [...UNITS.map((u) => ({ s: theUnit(u), name: u.name })), { s: thePod(), name: 'Drop pod' }].map((one) => ({ ...one, view: fit(one.s.parts, SIDE) }));
    const ground = 985, room = 1720, gap = 34, scale = (room - gap * (all.length - 1)) / all.reduce((sum, { s, view }) => sum + view.half[0] * 2 * s.metres, 0);
    c.strokeStyle = LINE;
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(0, ground);
    c.lineTo(W, ground);
    c.stroke();
    let x = (W - room) / 2;
    for (const { s, name, view } of all) {
      const k = scale * s.metres, half = view.half[0] * k;
      put(s, view, x + half, ground - (view.half[1] / 1.02) * k, k);
      text(name, x + half, ground + 28, 19, FAINT, 'center');
      x += half * 2 + gap;
    }
    UNITS.forEach((u, i) => into(theUnit(u), i < UNITS.length / 2 ? FACING_RIGHT : FACING_LEFT, 200 + i * 217, 190, 190, 200));
  },
};

/** Puts one picture at a time on the page for `scripts/page-shot.mjs`, or with `&show=<name>` just that one. */
export async function backdropSheets(): Promise<void> {
  await document.fonts.load('30px Electrolize');
  const canvas = document.createElement('canvas');
  canvas.width = W * FINE;
  canvas.height = H * FINE;
  document.body.append(canvas);
  const c = canvas.getContext('2d')!;
  const show = async (name: string): Promise<void> => {
    PICTURES[name](page(c));
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  };
  const one = new URLSearchParams(location.search).get('show');
  if (one && PICTURES[one]) return show(one);
  Object.assign(window, { __show: show, __shots: Object.keys(PICTURES) });
  await show('ship');
}
