import { describe, expect, it } from 'vitest';
import {
  CORNERS,
  Rng,
  STARTER_CLASSES,
  TaskType,
  TeamSight,
  Terrain,
  TILE,
  VisionGrid,
  createMatch,
  defineClass,
  inSight,
  setUpPlayer,
  viewersOf,
  visibleTo,
  type Simulation,
  type Viewer,
} from '../src';

/*
 * A team's sight is kept between callers and scanned again only when something that decides it changes. It must
 * always give what a fresh scan would: the server filters what each player is sent with it.
 */

function tiles(g: VisionGrid, t: Terrain): string {
  let s = '';
  for (let y = 0; y < t.height; y++) for (let x = 0; x < t.width; x++) s += g.seen(x, y) ? '1' : '0';
  return s;
}

/** A new grid with the map's smoke: nothing kept from before. */
function fresh(t: Terrain, viewers: readonly Viewer[]): string {
  const g = new VisionGrid(t.width, t.height);
  g.takeSmoke(VisionGrid.of(t));
  g.begin();
  g.add(t, viewers);
  return tiles(g, t);
}

describe('team sight', () => {
  it('matches a fresh scan however the viewers, the terrain and the smoke change', () => {
    const rng = new Rng(5);
    const t = new Terrain(48, 40);
    for (let i = 0; i < 80; i++) t.passable[rng.int(48 * 40)] = 0;
    t.version++;
    const at = () => (2 + rng.int(36 * 16) / 16) * TILE;
    const make = (): Viewer => {
      const v: Viewer = { x: at(), y: at(), r: (3 + rng.int(10)) * TILE };
      switch (rng.int(5)) {
        case 0:
          return { ...v, air: true };
        case 1:
          return { ...v, size: 2 };
        case 2:
          return { ...v, size: 0, heading: rng.int(628) / 100, half: 0.2 };
        case 3:
          return { ...v, size: 1, tall: true };
        default:
          return { ...v, size: 0 };
      }
    };
    const viewers: Viewer[] = Array.from({ length: 6 }, make);
    const sight = new TeamSight();
    let reused = 0;
    for (let round = 0; round < 1500; round++) {
      const i = rng.int(viewers.length);
      const v = viewers[i];
      switch (rng.int(12)) {
        case 0:
          viewers[i] = { ...v, x: v.x + rng.int(9) - 4, y: v.y + rng.int(9) - 4 }; // usually within its tile
          break;
        case 1:
          viewers[i] = { ...v, x: v.x + (rng.int(3) - 1) * TILE };
          break;
        case 2:
          if (v.half !== undefined) viewers[i] = { ...v, heading: v.heading! + 0.1 };
          break;
        case 3:
          viewers[i] = make();
          break;
        case 4:
          viewers[i] = { ...v, r: v.r - 1 }; // dusk
          break;
        case 5:
          if (viewers.length < 90) viewers.push(make());
          else viewers.length = 6;
          break;
        case 6:
          if (viewers.length > 1) viewers.pop();
          break;
        case 7:
          if (rng.int(4) === 0) t.occupy(rng.int(46), rng.int(38), 2, rng.int(2) === 0 ? 1 : -1);
          break;
        case 8:
          if (rng.int(4) === 0) VisionGrid.of(t).setSmoke(rng.int(2) === 0 ? [] : [rng.int(48), rng.int(40), 4]);
          break;
        default:
          break; // nothing moves
      }
      const before = sight.revision;
      expect(tiles(sight.look(t, viewers), t)).toBe(fresh(t, viewers));
      if (sight.revision === before) reused++;
    }
    expect(reused).toBeGreaterThan(300);
  });

  function battle(): Simulation {
    const sim = createMatch(9, 'great-plains');
    sim.requirePlacementVision = true;
    sim.devSun = 100;
    const { width, height } = sim.config;
    const army = STARTER_CLASSES.filter((c) => ['Scout', 'Hawk', 'Tank', 'Howitzer', 'Mortar Truck', 'Longbow', 'Spotlight Tower'].includes(c.name));
    // Two allies against a third side.
    sim.teams.set(1, 1);
    sim.teams.set(2, 1);
    sim.teams.set(3, 2);
    [1, 2, 3].forEach((owner, n) => {
      setUpPlayer(sim, owner, CORNERS[n], 2000);
      const classes = army.map((c) => defineClass(sim, owner, c));
      for (let i = 0; i < 40; i++) {
        const bp = classes[i % classes.length];
        const x = width / 2 + (n === 2 ? 6 : -6) + (i % 8) * (n === 2 ? 1.5 : -1.5);
        const y = height / 2 - 8 + n * 3 + Math.floor(i / 8) * 1.5;
        if (bp.stats.structure) continue;
        const e = sim.spawnUnit(bp, x * TILE, y * TILE);
        sim.issueCommand(owner, e, TaskType.Attack, n === 2 ? 30 : width - 30, height / 2, -1, false);
      }
    });
    sim.commit();
    return sim;
  }

  it('gives the server what a scan of its own would, and records the same explored ground', () => {
    const sim = battle();
    const stats = (e: number) => sim.stats(e);
    const teams = [new Set([1, 2]), new Set([3])];
    const explored = teams.map(() => new Uint8Array(sim.terrain.width * sim.terrain.height));
    const viewers = (mine: ReadonlySet<number>) => viewersOf(sim.world, mine, stats, (e) => sim.isSite(e), sim.sunNow(), sim.hazeNow());
    for (let t = 0; t < 200; t++) {
      const exploring = (sim.tick & 1) === 0;
      sim.step();
      for (const [n, mine] of teams.entries()) {
        const owner = mine.values().next().value!;
        const plain = visibleTo(sim.world, mine, stats, sim.terrain, sim.sunNow(), sim.hazeNow());
        const kept = visibleTo(sim.world, mine, stats, sim.terrain, sim.sunNow(), sim.hazeNow(), sim.teamSight(owner));
        expect([...kept]).toEqual([...plain]);
        // Point queries (placement, artillery, points of interest).
        const v = viewers(mine);
        for (let k = 0; k < 4; k++) {
          const x = ((t * 7 + k * 41) % sim.terrain.width) * TILE;
          const y = ((t * 13 + k * 29) % sim.terrain.height) * TILE;
          expect(sim.canSee(owner, v, x, y)).toBe(inSight(sim.terrain, v, x, y));
        }
        if (exploring) {
          const grid = new VisionGrid(sim.terrain.width, sim.terrain.height);
          grid.takeSmoke(VisionGrid.of(sim.terrain));
          grid.begin();
          grid.add(sim.terrain, v);
          for (let i = 0; i < grid.stamp.length; i++) if (grid.stamp[i] === grid.gen) explored[n][i] = 1;
          const map = (sim as unknown as { explored: Map<number, Uint8Array> }).explored.get(n === 0 ? -2 : -3)!;
          expect(map.every((v, i) => v === explored[n][i])).toBe(true);
        }
      }
      sim.commit();
    }
  }, 60_000);
});
