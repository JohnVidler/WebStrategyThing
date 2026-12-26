// Every frame's length from the page's first, and what ran in the long ones:
//   BROWSER=firefox node scripts/match-shots.mjs OUT_DIR scripts/match-hitches.mjs
// NOUPLOAD=1 leaves out the copy of the 3D picture into Pixi, which is most of a Firefox frame while each has a context of
// its own: what is left is the rest (and the 3D view stays empty).
// Phases: a match's first 10 s, a first fight with units not seen before, modules breaking, deaths, zooming out and back,
// the build list, and painting terrain. For each: frames over 25 and 50 ms, the time each function took in the phase
// (inclusive, so an outer one holds its inner ones), and the worst frames.

/** What is timed, by file (the end of its path): exported functions, and methods of exported classes. */
const TIMED = {
  '/gfx/picture.ts': { functions: ['pictureUrl', 'drawPicture'] },
  '/gfx/ghost.ts': { methods: { GhostArt: ['apply'] } },
  '/gfx/units/index.ts': { functions: ['buildUnitModel'] },
  '/gfx/lod/simple.ts': { functions: ['buildSimpleModel'] },
  '/gfx/units/damage.ts': { functions: ['looseParts'] },
  '/gfx/units/buildings/site.ts': { functions: ['siteModel'] },
  '/gfx/lod/pick.ts': { methods: { LodUnits: ['add', 'begin'] } },
  '/gfx/terrain/model.ts': { functions: ['buildTerrainModel'], methods: { TerrainBuilder: ['update', 'chunk'] } },
  '/gfx/terrain/index.ts': { functions: ['addTerrain'], methods: { TerrainLayer: ['refresh', 'work'] } },
  '/gfx/terrain/crystalGround.ts': { functions: ['buildCrystalField'] },
  '/gfx/scene.ts': { methods: { GfxScene: ['add', 'draw', 'repaint', 'drawShadows'] }, statics: { GfxScene: ['create'] } },
  '/gfx/match/view.ts': { methods: { MatchView: ['draw', 'entities', 'ensureTerrain', 'falling', 'scatter', 'upload'] } },
  '/src/renderer.ts': { methods: { Renderer: ['frame', 'sync', 'iconFor', 'texture', 'syncHeap'] } },
};

export const plugins = [{
  name: 'wst-timed',
  transform(code, file) {
    const hit = Object.entries(TIMED).find(([end]) => file.endsWith(end));
    if (!hit) return;
    const [, { functions = [], methods = {}, statics = {} }] = hit;
    let tail = '';
    for (const f of functions) tail += `\n${f} = globalThis.__timed?.('${f}', ${f}) ?? ${f};`;
    for (const [at, table] of [['.prototype', methods], ['', statics]]) {
      for (const [c, names] of Object.entries(table)) {
        for (const n of names) tail += `\nif (typeof ${c} !== 'undefined' && ${c}${at}.${n}) ${c}${at}.${n} = globalThis.__timed?.('${c}.${n}', ${c}${at}.${n}) ?? ${c}${at}.${n};`;
      }
    }
    return { code: code + tail, map: null };
  },
}];

const PROBE = `
  window.__frames = []; window.__calls = []; window.__marks = []; window.__said = []; window.__shots = [];
  window.__timed = (name, f) => function (...args) {
    if (window.__noUpload && name === 'MatchView.upload') return;
    const t = performance.now();
    try { return f.apply(this, args); } finally { const d = performance.now() - t; if (d >= 0.5 || name === 'MatchView.entities' || name === 'MatchView.draw' || name === 'Renderer.frame') __calls.push([t, d, name]); }
  };
  window.addEventListener('error', (e) => __said.push(String(e.message) + ' @ ' + e.filename + ':' + e.lineno));
  window.addEventListener('unhandledrejection', (e) => __said.push('rejection: ' + e.reason + ' ' + (e.reason && e.reason.stack)));
  for (const k of ['error', 'warn']) { const was = console[k].bind(console); console[k] = (...a) => { __said.push(k + ': ' + a.join(' ') + ' | ' + new Error().stack.split('\\n').slice(1, 6).join(' < ')); was(...a); }; }
  let last;
  const tick = () => { const now = performance.now(); if (last !== undefined) __frames.push([last, now - last]); last = now; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
`;

export default async function ({ match, dev, js, look, shot: take, sleep, size, preload }) {
  await preload(PROBE + (process.env.NOUPLOAD ? 'window.__noUpload = true;' : ''));
  // A screenshot stops the page for a while: its frames are not counted.
  const shot = async (name) => {
    await sleep(100);
    await js('__shots.push([performance.now()])');
    await take(name);
    await sleep(200);
    await js('__shots.at(-1).push(performance.now())');
  };
  await size(1512, 860, 2);
  const mark = (name) => js(`__marks.push([performance.now(), ${JSON.stringify(name)}])`);
  await match('great-plains', process.env.Q ?? '');
  await sleep(10000);
  const r = 'game.internals.renderer';
  await js(`(() => { const a = ${r}.app.renderer; a.render = __timed('pixi.render', a.render.bind(a)); })()`);
  await shot('start');
  const me = await js('game.internals.state.myId');
  await dev({ kind: 'fog', on: false });
  await dev({ kind: 'weather', sun: 100, wind: 30, sky: 0, intensity: 0, change: 0 });
  const [x, y] = await js(`[Math.round(${r}.camX), Math.round(${r}.camY)]`);
  await sleep(1500);

  await mark('fight');
  const army = ['Tank', 'Walker', 'Scout', 'Rocket Truck', 'Hawk', 'Juggernaut', 'Flamer', 'Lancer'];
  for (const [i, t] of army.entries()) await dev({ kind: 'spawn', owner: me, template: t, x: x - 7 + i * 2, y: y + 5, count: 3 });
  for (const [i, t] of army.entries()) await dev({ kind: 'spawn', owner: 0, template: t, x: x - 7 + i * 2, y: y + 10, count: 3 });
  await look(x, y + 6, 40);
  await sleep(5000);
  await shot('fight');

  await mark('breaking');
  const all = () => js(`[...${r}.sprites.entries()].filter(([, s]) => s.visible).map(([e]) => e)`);
  for (let i = 0; i < 5; i++) {
    await dev({ kind: 'damage', ids: await all(), amount: 25 });
    await sleep(800);
  }
  await shot('broken');

  await mark('deaths');
  for (let i = 0; i < 5; i++) {
    const list = await all();
    await dev({ kind: 'damage', ids: list.filter((_, k) => k % 5 === i), amount: 5000 });
    await sleep(700);
  }
  await sleep(1500);

  await mark('zoom');
  for (const z of [60, 48, 36, 30, 24, 18, 14, 11, 8, 11, 14, 18, 24, 30, 36, 48, 60]) {
    await look(x, y, z);
    await sleep(350);
  }
  await look(x, y, 28);
  await sleep(500);

  await mark('build list');
  const categories = await js(`document.querySelectorAll('#buildbar button.category').length`);
  for (let i = 0; i < Math.max(1, categories); i++) {
    await js(`document.querySelectorAll('#buildbar button.category')[${i}]?.click()`);
    await sleep(900);
  }
  await shot('buildlist');
  await js(`document.querySelectorAll('#buildbar button.category')[${Math.max(0, categories - 1)}]?.click()`);
  await sleep(300);

  await mark('painting');
  for (let i = 0; i < 12; i++) {
    await dev({ kind: 'terrain', x: x - 14 + i * 2, y: y - 8, r: 2, elevation: i % 3 === 0 ? -4 : 4 });
    await sleep(250);
  }
  await sleep(1000);
  await shot('painted');
  await mark('end');

  const got = await js('({ frames: __frames, calls: __calls, marks: __marks, said: __said, shots: __shots })');
  report(got);
}

function report({ frames: every, calls, marks, said, shots }) {
  const frames = every.filter(([t, d]) => !shots.some(([a, b]) => t < b && t + d > a));
  // The first phase runs from the page's first frame until the fight.
  const phases = [[0, 'start (first 10 s)'], ...marks];
  const f1 = (v) => v.toFixed(1);
  for (let p = 0; p + 1 < phases.length; p++) {
    const [from, name] = phases[p], to = phases[p + 1][0];
    const own = frames.filter(([t]) => t >= from && t < to);
    const lengths = own.map(([, d]) => d).sort((a, b) => a - b);
    const at = (q) => lengths[Math.floor((lengths.length - 1) * q)] ?? 0;
    console.log(`\n== ${name}: ${own.length} frames, median ${f1(at(0.5))}, 95% ${f1(at(0.95))}, max ${f1(at(1))}; over 25 ms: ${lengths.filter((d) => d > 25).length}, over 50 ms: ${lengths.filter((d) => d > 50).length}`);
    const sum = new Map();
    for (const [t, d, n] of calls) {
      if (t < from || t >= to) continue;
      const s = sum.get(n) ?? [0, 0, 0];
      sum.set(n, s);
      s[0]++;
      s[1] += d;
      s[2] = Math.max(s[2], d);
    }
    console.log('   ' + [...sum].sort((a, b) => b[1][1] - a[1][1]).map(([n, [c, total, max]]) => `${n} ${c}x ${f1(total)} (max ${f1(max)}, mean ${(total / c).toFixed(2)})`).join('\n   '));
    for (const [t, d] of [...own].sort((a, b) => b[1] - a[1]).slice(0, 5)) {
      if (d <= 25) break;
      const ran = new Map();
      for (const [ct, cd, n] of calls) if (ct >= t - 0.5 && ct < t + d && cd >= 1) ran.set(n, (ran.get(n) ?? 0) + cd);
      console.log(`   frame ${f1(d)} ms at ${Math.round(t)}: ${[...ran].sort((a, b) => b[1] - a[1]).slice(0, 7).map(([n, v]) => `${n} ${f1(v)}`).join(', ') || '(nothing timed)'}`);
    }
  }
  console.log('\nsaid:', [...new Set(said.filter((t) => !/Music|sound tag/.test(t)))].slice(0, 12).map((t) => t.slice(0, 900)).join('\n  '));
}
