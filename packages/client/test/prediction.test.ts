import { describe, expect, it } from 'vitest';
import { CORNERS, createMatch, defineClass, ROUTE_WAYPOINTS, setUpPlayer, STARTER_CLASSES, TaskType, TILE } from '@wst/engine';
import { Motion, TickClock, unitPlan, type UnitRoute } from '../src/prediction';

/** Feeds one thing's positions (tiles along x) to a Motion, a tick each. */
function follow(motion: Motion, tick: number, x: number, now: number, y = 0): void {
  motion.begin(now);
  if (tick === 0) motion.start(0, x, y);
  else motion.leave(0);
  motion.curX[0] = x;
  motion.curY[0] = y;
  motion.settle(tick, now);
  motion.join(0);
  motion.end(now);
}
/** Straight on, two ticks far. */
const straight = (e: number, m: Motion, out: Float64Array): number => {
  const dx = m.curX[e] - m.prevX[e], dy = m.curY[e] - m.prevY[e];
  out.set([m.curX[e] + dx, m.curY[e] + dy, m.curX[e] + 2 * dx, m.curY[e] + 2 * dy]);
  return 2;
};

describe('the tick clock', () => {
  it('is not moved by one late tick', () => {
    const c = new TickClock();
    for (let i = 0; i < 10; i++) c.arrive(i, 40 + i * 100 + (i === 9 ? 80 : 0));
    expect(c.phase(40 + 900 + 80)).toBeCloseTo(0.8);
  });

  it('stands still while the match is paused, and starts afresh after', () => {
    const c = new TickClock();
    for (let i = 0; i < 10; i++) c.arrive(i, i * 100);
    c.arrive(9, 1000);
    expect(c.held).toBe(true);
    expect(c.phase(60_000)).toBe(1);
    c.arrive(10, 60_050);
    expect(c.phase(60_050)).toBeCloseTo(0);
  });

  it('sets itself again when the server has lost time', () => {
    const c = new TickClock();
    for (let i = 0; i < 10; i++) c.arrive(i, i * 100);
    for (let i = 10; i < 15; i++) c.arrive(i, i * 100 + 500);
    expect(c.phase(1400 + 500)).toBeLessThan(0.05);
  });

  it('follows a server that is slow for good', () => {
    const c = new TickClock();
    for (let i = 0; i < 60; i++) c.arrive(i, i * 125);
    expect(c.phase(59 * 125)).toBeLessThan(0.1);
    expect(c.phase(59 * 125 + 62.5)).toBeCloseTo(0.5, 1);
  });
});

describe('motion between ticks', () => {
  it('goes on while a tick is late, for two ticks and no more', () => {
    const m = new Motion(straight);
    for (let i = 0; i < 5; i++) follow(m, i, i, i * 100);
    m.frame(550);
    expect(m.x(0)).toBeCloseTo(4.5);
    m.frame(5000);
    expect(m.x(0)).toBeCloseTo(6);
  });

  it('does not jump when a wrong guess is put right, and reports how far off it was', () => {
    const reports: number[][] = [];
    const m = new Motion(straight, (...r) => reports.push(r));
    for (let i = 0; i < 5; i++) follow(m, i, i, i * 100);
    m.frame(580);
    const before = m.x(0);
    follow(m, 5, 4, 580); // it had stopped
    expect(m.x(0)).toBeCloseTo(before);
    m.frame(1000);
    expect(m.x(0)).toBeCloseTo(4, 1);
    expect(reports).toHaveLength(1);
    expect(reports[0][0]).toBe(1);
    expect(reports[0][2]).toBeCloseTo(0.8);
  });

  it('puts what was moved far away there at once', () => {
    const m = new Motion(straight);
    for (let i = 0; i < 5; i++) follow(m, i, i, i * 100);
    follow(m, 5, 50, 500);
    m.frame(600);
    expect(m.x(0)).toBe(50);
  });

  it('keeps its figures when it grows', () => {
    const m = new Motion(straight);
    for (let i = 0; i < 5; i++) follow(m, i, i, i * 100);
    m.ensure(5000);
    m.frame(450);
    expect(m.x(0)).toBeCloseTo(3.5);
  });
});

/** Arrival times of `n` ticks over a link with jitter and packets sent again, from a fixed seed. */
function arrivals(n: number, jitter: number, loss: number, spike: number): number[] {
  let s = 7;
  const random = (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out: number[] = [];
  let last = 0;
  for (let i = 0; i < n; i++) {
    const swing = Math.abs(jitter * Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random()));
    last = Math.max(last, i * 100 + 40 + swing + (random() < loss ? spike : 0));
    out.push(last);
  }
  return out;
}

describe('a real match over a bad link', () => {
  const TICKS = 600;
  const sim = createMatch(9, 'great-plains');
  const { width, height } = sim.config;
  const units: number[] = [];
  setUpPlayer(sim, 1, CORNERS[0], 2000);
  const classes = ['Scout', 'Tank', 'Lancer', 'Rocket Truck', 'Walker', 'Hawk'].map((n) => defineClass(sim, 1, STARTER_CLASSES.find((c) => c.name === n)!));
  for (let i = 0; i < 36; i++) units.push(sim.spawnUnit(classes[i % 6], (30 + (i % 9) * 3) * TILE, (30 + Math.floor(i / 9) * 3) * TILE));
  sim.commit();
  const xs: number[][] = [], ys: number[][] = [], routes: (UnitRoute | null)[][] = [];
  let seed = 1;
  const random = (): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
  for (let t = 0; t < TICKS; t++) {
    units.forEach((e, i) => {
      sim.energy.f.amount[e] = sim.stats(e).energyCapacity;
      if ((t + i * 5) % 100 === 0) sim.issueCommand(1, e, TaskType.Move, 5 + Math.floor(random() * (width - 10)), 5 + Math.floor(random() * (height - 10)), -1, false);
    });
    sim.step();
    xs.push(units.map((e) => sim.pos.f.x[e] / TILE));
    ys.push(units.map((e) => sim.pos.f.y[e] / TILE));
    routes.push(units.map((e) => {
      const path = sim.motion.f.moving[e] ? sim.paths[e] : undefined;
      return path?.length ? { points: path.slice(0, ROUTE_WAYPOINTS * 2), more: path.length > ROUTE_WAYPOINTS * 2 } : null;
    }));
    sim.commit();
  }

  /** Plays the match at 60 fps: the share of moving units' frames that stood still or leapt, and how far off they were on average. */
  function play(at: number[], known: boolean): { frozen: number; leapt: number; off: number } {
    let k = 0;
    const m = new Motion(unitPlan({ terrain: () => sim.terrain, stats: (i) => sim.stats(units[i]), route: (i) => (known ? routes[k - 1][i] : undefined) }));
    const lx = new Float64Array(units.length), ly = new Float64Array(units.length);
    let n = 0, frozen = 0, leapt = 0, off = 0;
    for (let now = 0; now < at[TICKS - 1]; now += 1000 / 60) {
      while (at[k] <= now) {
        m.begin(at[k]);
        for (let i = 0; i < units.length; i++) {
          if (k === 0) m.start(i, xs[0][i], ys[0][i]);
          else m.leave(i);
          m.curX[i] = xs[k][i];
          m.curY[i] = ys[k][i];
        }
        m.settle(k, at[k]);
        k++;
        for (let i = 0; i < units.length; i++) m.join(i);
        m.end(at[k - 1]);
      }
      m.frame(now);
      if (k < 5) continue;
      const s = (now - 40) / 100 - 1, a = Math.min(TICKS - 2, Math.floor(s)), f = Math.min(1, s - a);
      for (let i = 0; i < units.length; i++) {
        const x = m.x(i), y = m.y(i);
        const vx = xs[a + 1][i] - xs[a][i], vy = ys[a + 1][i] - ys[a][i], v = Math.hypot(vx, vy);
        const moved = Math.hypot(x - lx[i], y - ly[i]) * 6;
        lx[i] = x;
        ly[i] = y;
        if (v < 0.03 || k === 5) continue;
        n++;
        if (moved < v * 0.1) frozen++;
        if (moved > v * 2) leapt++;
        off += Math.hypot(x - xs[a][i] - vx * f, y - ys[a][i] - vy * f);
      }
    }
    return { frozen: (100 * frozen) / n, leapt: (100 * leapt) / n, off: off / n };
  }

  it('hides ordinary Wi-Fi almost wholly', () => {
    const r = play(arrivals(TICKS, 20, 0.02, 120), true);
    expect(r.frozen).toBeLessThan(0.5); // 3.5 before
    expect(r.leapt).toBeLessThan(0.5); // 2.6 before
    expect(r.off).toBeLessThan(0.02);
  });

  it('hides most of a poor link', () => {
    const r = play(arrivals(TICKS, 40, 0.05, 200), true);
    expect(r.frozen).toBeLessThan(3); // 15 before
    expect(r.leapt).toBeLessThan(1.5); // 5 before
    expect(r.off).toBeLessThan(0.05);
  });

  it('is nearer with the routes known than without', () => {
    const at = arrivals(TICKS, 40, 0.05, 200);
    expect(play(at, true).off).toBeLessThan(play(at, false).off);
  });
});
