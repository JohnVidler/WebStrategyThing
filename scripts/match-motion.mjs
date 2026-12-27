// How evenly units move on screen over simulated links, in a real match:
//   BROWSER=firefox node scripts/match-shots.mjs OUT_DIR scripts/match-motion.mjs
// Each link of the Dev Options "Simulate network" picker is tried for 8 s with units driving about, about a minute in all (LINKS=2,3 tries only those, by their place in the picker). For every moving unit and
// frame: the share that stood still, and that leapt over twice the distance, both as drawn and as the plain slide from tick to
// tick (how it was drawn before prediction.ts) would have put it. Then the network graph's own figures, and a picture of it.

export default async function ({ match, js, sleep, shot, size, dev, send, look }) {
  await size(1512, 860, 1);
  await match('great-plains', '');
  await sleep(9000);
  const me = await js('game.internals.state.myId');
  await dev({ kind: 'fog', on: false });
  await dev({ kind: 'weather', sun: 100, wind: 30, sky: 0, intensity: 0, change: 0 });
  for (const [i, t] of ['Scout', 'Tank', 'Walker', 'Rocket Truck', 'Lancer', 'Hawk'].entries()) await dev({ kind: 'spawn', owner: me, template: t, x: 50 + i * 4, y: 60, count: 6 });
  await sleep(1500);
  await js(`(() => {
    window.net = __exposed.get('net').value; net.graph = true;
    const r = game.internals.renderer, m = r.motion;
    const begin = m.begin.bind(m); let at = 0;
    m.begin = (now) => { at = now; begin(now); };
    const last = new Map();
    window.__motion = { drawn: [0, 0], plain: [0, 0], n: 0, cost: 0, frames: 0, sync: 0, syncs: 0 };
    const sync = r.sync.bind(r); r.sync = (i) => { const t = performance.now(); sync(i); __motion.sync += performance.now() - t; __motion.syncs++; };
    let was = 0;
    r.app.ticker.add(() => {
      const now = performance.now(), dt = now - was; was = now;
      if (dt > 60) { last.clear(); return; }
      const a = Math.min(1, (now - at) / 100), t0 = performance.now();
      for (const e of r.sprites.keys()) {
        const st = game.internals.state.stats(e); if (!st || st.structure) continue;
        const v = Math.hypot(m.curX[e] - m.prevX[e], m.curY[e] - m.prevY[e]);
        const x = m.x(e), y = m.y(e), px = m.prevX[e] + (m.curX[e] - m.prevX[e]) * a, py = m.prevY[e] + (m.curY[e] - m.prevY[e]) * a;
        const l = last.get(e);
        if (l && v > 0.05 && l.v > 0.05) {
          const want = v * dt / 100, d = Math.hypot(x - l.x, y - l.y), p = Math.hypot(px - l.px, py - l.py), o = __motion;
          o.n++;
          if (d < want * 0.1) o.drawn[0]++; if (d > want * 2) o.drawn[1]++;
          if (p < want * 0.1) o.plain[0]++; if (p > want * 2) o.plain[1]++;
        }
        last.set(e, { x, y, px, py, v });
      }
      __motion.cost += performance.now() - t0; __motion.frames++;
    });
  })()`);
  const units = await js(`(() => { const s = game.internals.state; return units.mine().filter((u) => { const st = s.stats(u.id); return st && !st.structure && st.speed > 0; }).map((u) => u.id); })()`);
  console.log('units', units.length);
  await look(64, 64, 24);
  await js(`document.getElementById('dev-button').click()`);
  const names = await js(`(() => { window.__pick = [...document.querySelectorAll('#dev-panel select')].find((s) => [...s.options].some((o) => o.textContent.startsWith('Wi-Fi'))); return [...__pick.options].map((o) => o.textContent); })()`);
  await js(`document.getElementById('dev-button').click()`);
  const only = process.env.LINKS?.split(',').map(Number);
  for (const [i, name] of names.entries()) {
    if (only && !only.includes(i)) continue;
    await js(`(() => { __pick.value = '${i}'; __pick.dispatchEvent(new Event('change')); })()`);
    const drive = async (k) => { for (const [n, u] of units.entries()) await send({ t: 'command', units: [u], task: 1, x: 40 + ((n * 7 + k * 23) % 48), y: 40 + ((n * 13 + k * 31) % 48), target: -1, queue: false }); };
    await drive(i * 3);
    await sleep(1500);
    await js(`net.reset(); Object.assign(__motion, { drawn: [0, 0], plain: [0, 0], n: 0, cost: 0, frames: 0, sync: 0, syncs: 0 })`);
    for (let k = 1; k <= 2; k++) { await drive(i * 3 + k); await sleep(4000); }
    console.log(name.padEnd(28), await js(`(() => { const o = __motion, p = (n) => (100 * n / Math.max(1, o.n)).toFixed(1) + '%'; const s = net.summary();
      return 'still ' + p(o.plain[0]) + ' -> ' + p(o.drawn[0]) + ', leapt ' + p(o.plain[1]) + ' -> ' + p(o.drawn[1]) + ' | n ' + o.n + ' | sync ' + (o.sync / o.syncs).toFixed(2) + ' ms | jitter ' + s.jitterMs + ' ms, gap ' + s.tickMeanMs + ', guessed ' + s.guessedPercent + '%, off ' + s.missMeanTiles + ' worst ' + s.missWorstTiles + ', in ' + s.rateIn; })()`));
    await shot('net-' + i);
  }
}
