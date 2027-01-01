/**
 * The mothership's blueprint sheet, drawn from its real mesh so it cannot go out of date: top and side views, and
 * sections through the pod bay and the spin habitat. Shown at `blueprint.html`;
 * `node scripts/page-shot.mjs blueprint.html design-docs/graphics/mothership-blueprint.png 4200 2960` prints it. Distances come from `plan.ts`.
 */
import { CABIN, FIRST, PITCH, POD_BAYS, POD_ROWS, SHIP_BOW, STATIONS, buildMothership, podNumber } from '../mothership/model';
import { BAY_CABIN, HULL_LENGTH_M, HULL_STERN, METRES, COMMAND_DECK, RING } from '../mothership/plan';
import { SPIN_RADIUS, SPIN_X, buildSpinner } from '../mothership/spinner';
import { FAINT, LINE, NOTE, W, paper, printer } from './print';


export async function shipSheet(): Promise<void> {
  const { c, text, stroke, callout, measure: measured } = await paper();
  const measure = (x0: number, y0: number, x1: number, y1: number, px: number): void => measured(x0, y0, x1, y1, `${Math.round(px * METRES)} m`);
  // Its number 1 module up, so the plan shows a module over the spine.
  const print = printer([buildMothership({ closed: true }), { ...buildSpinner(), roll: Math.PI / 2 }], 10);
  const scale = 0.59, mid = (SHIP_BOW + HULL_STERN) / 2, cx = W / 2;
  const at = (x: number): number => cx + (x - mid) * scale;

  text('MOTHERSHIP', 90, 100, 58);
  text('General arrangement. Drawn from the ship’s mesh (mothership/model.ts); positions are ship pixels, x to the bow, y to starboard, z up.', 90, 156, 26, FAINT);

  // ---- Top ----
  const topY = 830;
  const top = print({ ahead: [0, 0, -1], right: [1, 0, 0], up: [0, -1, 0], middle: [mid, 0, 0], half: [3300, 830] }, scale);
  c.drawImage(top, cx - top.width / 2, topY - top.height / 2);
  text('TOP (bow to the right, port side up)', 90, 226, 30);
  const y = (v: number): number => topY + v * scale;
  measure(at(HULL_STERN), 1390, at(SHIP_BOW), 1390, SHIP_BOW - HULL_STERN);
  for (const x of [HULL_STERN, SHIP_BOW]) stroke([[at(x), y(180)], [at(x), 1405]], FAINT, 1.5);
  measure(at(-3370), y(-771), at(-3370), y(771), 1542);
  for (let i = 0; i < STATIONS; i++) for (const side of [-1, 1]) POD_ROWS.forEach((row, r) => {
    const empty = POD_BAYS.some((b) => b.number === podNumber(r, side, i)) || (r === 0 && side === 1 && i === 6);
    text(String(podNumber(r, side, i)).padStart(2, '0'), at(FIRST + i * PITCH), y(side * row.y), 28, empty ? FAINT : LINE, 'center');
  });
  for (const [label, x, yy, ty] of [['Main engines', -3000, -420, 300], ['Radiators', -2350, -640, 300], ['Reactors', -2350, 0, 350], ['Propellant tanks', -1850, -262, 300], ['Pod cradles 01 to 32', -900, -418, 300], ['Pod crane', FIRST + 6 * PITCH + 30, -300, 300], ['Spin habitat', SPIN_X, -430, 300], ['Main hangar', 1880, 0, 350], ['Flank hangars', 2265, -470, 300], ['Command tower', 2300, -60, 350], ['Sensor boom', 2980, 0, 300]] as const) callout(label, at(x) + (label === 'Command tower' ? 130 : label === 'Main hangar' ? -90 : 0), ty, at(x), y(yy));
  // Station marks: where to put things.
  for (let x = -3000; x <= 3000; x += 500) { stroke([[at(x), 1310], [at(x), 1330]], LINE, 2); text(String(x), at(x), 1348, 22, FAINT, 'center'); }

  // ---- The rooms the game shows from inside ----
  const ex = FIRST + CABIN.station * PITCH, ey = CABIN.front;
  c.fillStyle = 'rgba(255, 200, 97, 0.16)';
  c.beginPath();
  c.moveTo(at(ex), y(ey));
  c.lineTo(at(ex - 330), y(700));
  c.lineTo(at(ex + 330), y(700));
  c.fill();
  callout('A  Pod bay cabin', at(ex), 1260, at(ex), y(ey), NOTE);
  stroke([[at(RING.x - 30), y(-446)], [at(RING.x - 700), y(-560)], [at(RING.x - 700), y(560)], [at(RING.x - 30), y(446)]], NOTE, 2, [14, 10]);
  callout('B  Habitat ring (windows look aft)', at(RING.x), 1260, at(RING.x), y(440), NOTE);
  const [px, py] = COMMAND_DECK.at, [pw, ph] = COMMAND_DECK.size;
  c.strokeStyle = NOTE;
  c.lineWidth = 3;
  c.strokeRect(at(px - pw / 2), y(py - ph / 2), pw * scale, ph * scale);
  callout('C  Command deck', at(px) + 60, 1260, at(px), y(py + ph / 2), NOTE);

  // ---- Side ----
  const sideY = 1760;
  const side = print({ ahead: [0, -1, 0], right: [1, 0, 0], up: [0, 0, 1], middle: [mid, 0, 0], half: [3300, 520] }, scale);
  c.drawImage(side, cx - side.width / 2, sideY - side.height / 2);
  text('SIDE (from starboard)', 90, 1470, 30);
  const z = (v: number): number => sideY - v * scale;
  stroke([[at(-3300), z(0)], [at(3300), z(0)]], FAINT, 1.5, [30, 8, 6, 8]);
  text('z = 0', at(3300) + 10, z(0), 22, FAINT);
  callout('A', at(ex), 1520, at(ex), z(CABIN.roof), NOTE);
  callout('B', at(RING.x) + 70, 1500, at(RING.x), z(425), NOTE);
  callout('C', at(px) + 40, 1520, at(px), z(0), NOTE);
  measure(at(SPIN_X + 300), z(SPIN_RADIUS), at(SPIN_X + 300), z(-SPIN_RADIUS), SPIN_RADIUS * 2);

  // ---- Sections ----
  const big = 0.86, secY = 2510;
  const slab = (title: string, x: number, sx: number, thick: number, marks: (px: (v: number) => number, py: (v: number) => number) => void): void => {
    const pic = print({ ahead: [1, 0, 0], right: [0, 1, 0], up: [0, 0, 1], middle: [x, 0, 0], half: [830, 500], slab: [0, thick] }, big);
    c.drawImage(pic, sx - pic.width / 2, secY - pic.height / 2);
    text(title, sx, 2050, 30, LINE, 'center');
    marks((v) => sx + v * big, (v) => secY - v * big);
  };
  slab(`SECTION A: through station ${CABIN.station}, x = ${FIRST + CABIN.station * PITCH}, looking forward`, FIRST + CABIN.station * PITCH, 900, 175, (X, Y) => {
    const az = CABIN.floor + 20;
    c.fillStyle = 'rgba(255, 200, 97, 0.14)';
    c.beginPath();
    c.moveTo(X(CABIN.front - 30), Y(az));
    for (const [v, w] of [[760, 150], [760, -390], [200, -40]]) c.lineTo(X(v), Y(w));
    c.fill();
    c.strokeStyle = NOTE;
    c.lineWidth = 3;
    c.strokeRect(X(CABIN.back), Y(CABIN.roof), (CABIN.front - CABIN.back) * big, (CABIN.roof - CABIN.floor) * big);
    callout('A  Cabin on the spine', X(-250), Y(330), X(20), Y(CABIN.roof), NOTE);
    callout(`Pod ${BAY_CABIN.inner}, inner row`, X(250), Y(330), X(POD_ROWS[0].y), Y(16));
    callout(`Cradle ${BAY_CABIN.outer}, outer row (pod out)`, X(560), Y(250), X(POD_ROWS[1].y), Y(-70));
    callout('Outrigger', X(620), Y(-250), X(568), Y(-64));
    measure(X(0), Y(-390), X(568), Y(-390), 568);
  });
  slab(`SECTION B: through the habitat, x = ${SPIN_X}, looking forward`, SPIN_X - 30, 2680, 200, (X, Y) => {
    c.strokeStyle = NOTE;
    c.lineWidth = 3;
    for (const r of [RING.floor, RING.ceiling]) { c.beginPath(); c.arc(X(0), Y(0), r * big, 0.62, 1.48); c.stroke(); }
    callout('B  Ring corridor: floor outward', X(640), Y(-330), X(Math.cos(0.95) * 425), Y(-Math.sin(0.95) * 425), NOTE);
    measure(X(0), Y(0), X(-RING.floor * 0.866), Y(-RING.floor * 0.5), RING.floor);
    text('floor radius', X(-260), Y(-190), 22, FAINT, 'center');
  });
  const lines = [`Length  ${Math.round(HULL_LENGTH_M)} m`, `Beam  ${Math.round(1542 * METRES)} m`, `Scale  1 ship px = ${METRES} m`, `Drop pod  ${Math.round(256 * METRES)} x ${Math.round(151 * METRES)} m`, 'Cradles  32, in 8 stations', `Station pitch  ${Math.round(PITCH * METRES)} m`, `Ring corridor  ${(RING.half * 2 * METRES).toFixed(1)} m wide,`, `  ${((RING.floor - RING.ceiling) * METRES).toFixed(1)} m high`, 'Faint numbers: empty cradles', 'Amber: rooms seen in briefings'];
  c.strokeStyle = LINE;
  c.lineWidth = 2;
  c.strokeRect(3600, 2160, 510, 560);
  text('PARTICULARS', 3630, 2204, 32);
  lines.forEach((l, i) => text(l, 3630, 2264 + i * 46, 27, l.startsWith('Amber') ? NOTE : LINE));
}
