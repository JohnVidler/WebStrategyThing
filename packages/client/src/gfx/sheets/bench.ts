/**
 * How long a frame takes: 500 instances of unit models (hulls and turrets) moving on a generated 128 x 128 map, first all
 * in view at `ppt`, then the whole map far out on the coarse terrain. `?seconds=` is the time given to each. `?units=` asks for
 * so many whole units instead, and `?battle=1` damages them all, a quarter each at 0.35, 0.55, 0.75 and 1 with matching models.
 */
import { HARVESTER_CLASS, HAWK_CLASS, Rng, SCOUT_CLASS, SKIMMER_CLASS, TANK_CLASS, WALKER_CLASS, generateTerrain } from '@wst/engine';
import type { Sheet } from '../review';
import { placeChild, type Camera, type Instance } from '../scene';
import { addTerrain, buildTerrainModel } from '../terrain';
import { BLUE, RED } from '../units/ground';
import { addUnit, type Placed } from '../units/place';

const INSTANCES = 500;

const sheet: Sheet = ({ scene, ppt, tilt, day, width, height, view, label }) => {
  const seconds = Number(new URLSearchParams(location.search).get('seconds') ?? 3);
  const terrain = generateTerrain(128, 128, new Rng(11), [{ x: 64, y: 64, r: 8 }], 'standard', 2.5, false, { lakes: 2, lava: 1, chasms: 1 });
  const full = addTerrain(scene, buildTerrainModel(terrain, 11));
  const coarse = addTerrain(scene, buildTerrainModel(terrain, 11, { detail: 'coarse' }));
  const query = new URLSearchParams(location.search);
  const wanted = Number(query.get('units') ?? 0), battle = query.get('battle') === '1';
  const wears = battle ? ([[1, 0.35], [2, 0.55], [2, 0.75], [3, 1]] as const) : ([[0, 0]] as const);
  const designs = [SCOUT_CLASS, TANK_CLASS, HARVESTER_CLASS, WALKER_CLASS, HAWK_CLASS, SKIMMER_CLASS].flatMap((c) => wears.map(([level, damage], seed) => ({ damage, placed: addUnit(scene, c.parts, { level, seed }) })));

  const rng = new Rng(5);
  const random = (): number => rng.int(10_000) / 10_000;
  const units: { pieces: Instance[]; design: Placed; x: number; y: number; turn: number }[] = [];
  const near: Camera = { x: 64, y: 64, ppt, tilt };
  let total = 0;
  while (wanted ? units.length < wanted : total < INSTANCES) {
    const { damage, placed: design } = designs[units.length % designs.length];
    const x = near.x + (random() - 0.5) * (width / ppt - 3), y = near.y + (random() - 0.5) * (height / ppt - 3);
    const pieces = design.at(x, y, random() * 6.28, units.length % 2 ? RED : BLUE, 0, 0.5, undefined, { damage, seed: units.length }).slice(0, wanted ? undefined : INSTANCES - total);
    total += pieces.length;
    units.push({ pieces, design, x, y, turn: random() - 0.5 });
  }
  const items: Instance[] = [...full.all];
  for (const u of units) items.push(...u.pieces);

  const move = (frame: number): void => {
    for (const u of units) {
      const hull = u.pieces[0];
      hull.heading += u.turn * 0.03;
      // Round a small circle about its own spot, so none leave the picture.
      hull.x = u.x + Math.cos(hull.heading) * 0.8;
      hull.y = u.y + Math.sin(hull.heading) * 0.8;
      for (let i = 1; i < u.pieces.length; i++) placeChild(hull, u.design.model.pieces[i - 1].pivot, u.pieces[i], Math.sin(frame * 0.05 + i));
    }
  };

  const gl = scene.canvas.getContext('webgl2')!;
  const pixel = new Uint8Array(4);
  const run = (camera: Camera): string => {
    let frames = 0, draws = 0, worstDraw = 0, whole = 0, worstWhole = 0;
    const end = performance.now() + seconds * 1000;
    // The first few frames set up buffers and the shadow map: left out of the sums.
    const warm = 3;
    while (frames < warm + 5 || (performance.now() < end && frames < 600)) {
      move(frames);
      const a = performance.now();
      scene.draw(width, height, camera, items, { day, time: frames / 60 });
      const b = performance.now();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      const c = performance.now();
      if (frames++ < warm) continue;
      draws += b - a;
      whole += c - a;
      worstDraw = Math.max(worstDraw, b - a);
      worstWhole = Math.max(worstWhole, c - a);
    }
    const n = frames - warm;
    return `${units.length} units; ${n} frames; draw() ${(draws / n).toFixed(2)} ms mean, ${worstDraw.toFixed(1)} worst; with readPixels ${(whole / n).toFixed(1)} ms mean, ${worstWhole.toFixed(1)} worst; ${scene.stats.instances} instances, ${Math.round(scene.stats.triangles / 1000)}k triangles`;
  };

  const close = run(near);
  items.length = 0;
  items.push(...coarse.all);
  for (const u of units) items.push(...u.pieces);
  const far = run({ x: 64, y: 64, ppt: 8, tilt });

  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  const software = /swiftshader|software|llvmpipe/i.test(renderer);
  // The last picture: close up again.
  items.length = 0;
  items.push(...full.all);
  for (const u of units) items.push(...u.pieces);
  view(0, 0, width, height, near, items);
  const lines = [`${width} x ${height}, ${renderer}${software ? ' (SOFTWARE renderer: frame times say nothing about a real card)' : ''}`, `ppt ${ppt}, full terrain: ${close}`, `ppt 8, coarse terrain: ${far}`];
  lines.forEach((text, i) => {
    label(width / 2, 16 + i * 20, text);
    console.warn(text);
  });
};

export default sheet;
