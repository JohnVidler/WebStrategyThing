import { describe, expect, it } from 'vitest';
import {
  emptyNetwork,
  gap,
  powerLinks,
  powerTopology,
  Rng,
  Simulation,
  STARTER_CLASSES,
  CHARGING_PAD_CLASS,
  PYLON_CLASS,
  SOLAR_CLASS,
  STEAM_CLASS,
  DOME_CLASS,
  STORAGE_CLASS,
  type ClassTemplate,
  type PowerNode,
} from '../src';

/*
 * The power rebuild pairs only same-owner nodes and is skipped when a module that breaks or is mended cannot change
 * it. Both have to give exactly what pairing everything and rebuilding every time gave.
 */

/** `powerLinks` as it was: every pair of every owner, then the owner test. */
function allPairsLinks(nodes: readonly PowerNode[]): [number, number][] {
  const candidates: { i: number; j: number; gap: number; dist: number }[] = [];
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i];
      const b = nodes[j];
      const g = gap(a, b);
      if (a.owner !== b.owner || g > Math.max(a.reach, b.reach)) continue;
      const dx = a.x + a.size / 2 - (b.x + b.size / 2);
      const dy = a.y + a.size / 2 - (b.y + b.size / 2);
      candidates.push({ i, j, gap: g, dist: dx * dx + dy * dy });
    }
  }
  candidates.sort((p, q) => p.gap - q.gap || p.dist - q.dist || p.i - q.i || p.j - q.j);
  const parent = nodes.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const links: [number, number][] = [];
  const attached = new Set<number>();
  for (const c of candidates) {
    const aSite = nodes[c.i].site === true;
    const bSite = nodes[c.j].site === true;
    if (aSite && bSite) continue;
    if (aSite || bSite) {
      const site = aSite ? c.i : c.j;
      if (attached.has(site)) continue;
      attached.add(site);
      links.push([c.i, c.j]);
      continue;
    }
    const a = find(c.i);
    const b = find(c.j);
    if (a === b) continue;
    parent[a] = b;
    links.push([c.i, c.j]);
  }
  return links;
}

describe('power links', () => {
  it('are the same from same-owner pairs as from all pairs', () => {
    const rng = new Rng(11);
    for (let round = 0; round < 200; round++) {
      const nodes: PowerNode[] = [];
      const count = 2 + rng.int(60);
      const owners = 1 + rng.int(4);
      const spread = 8 + rng.int(60);
      for (let i = 0; i < count; i++)
        nodes.push({ e: i, owner: 1 + rng.int(owners), x: rng.int(spread), y: rng.int(spread), size: 1 + rng.int(4), reach: rng.int(4) === 0 ? 3 + rng.int(12) : 1, site: rng.int(6) === 0 });
      expect(powerLinks(nodes)).toEqual(allPairsLinks(nodes));
    }
  });

  it('give every cluster a route to every other over a long chain of bridges', () => {
    const nodes: PowerNode[] = Array.from({ length: 6 }, (_, i) => ({ e: i, owner: 1, x: i * 5, y: 0, size: 1, reach: 8 }));
    const { topologies } = powerTopology(nodes, nodes.map(() => 0), powerLinks(nodes), 1, () => 10);
    const [topo] = topologies;
    expect(topo.clusters).toBe(6);
    expect(topo.routes[0].order).toEqual([0, 1, 2, 3, 4, 5]);
    expect(topo.routes[0].via).toEqual([-1, 0, 1, 2, 3, 4]);
    expect(topo.routes[3].order).toEqual([3, 2, 4, 1, 5, 0]);
  });
});

/** The parts of the networks a rebuild decides (the rest is worked out every tick). */
function shape(sim: Simulation) {
  const keys = Object.keys(emptyNetwork()).filter((k) => !['supply', 'demand', 'stored', 'capacity', 'delivered', 'flow'].includes(k));
  return {
    networks: sim.networks.map((n) => Object.fromEntries(keys.map((k) => [k, JSON.parse(JSON.stringify((n as unknown as Record<string, unknown>)[k])) as unknown]))),
    of: sim.powerNodes().map((n) => [n.e, sim.networkOf[n.e], sim.ventsUnder[n.e]]),
  };
}

describe('a skipped power rebuild', () => {
  const classes: ClassTemplate[] = [SOLAR_CLASS, STORAGE_CLASS, CHARGING_PAD_CLASS, PYLON_CLASS, STEAM_CLASS, DOME_CLASS, ...STARTER_CLASSES.filter((c) => c.name.endsWith('Turret') || c.name.endsWith('Tower'))];

  function base(seed: number) {
    const sim = new Simulation({ width: 96, height: 96, seed });
    const rng = new Rng(seed);
    const buildings: number[] = [];
    for (const owner of [1, 2]) {
      const bps = classes.map((c) => sim.blueprints.define(owner, c.name, [...c.parts]));
      for (let i = 0; i < 80; i++) {
        const bp = bps[rng.int(bps.length)];
        try {
          buildings.push(sim.spawnStructure(bp, (owner === 1 ? 2 : 48) + rng.int(40), 2 + rng.int(88), 1, rng.int(8) !== 0));
        } catch {
          /* taken */
        }
      }
    }
    return { sim, rng, buildings };
  }

  it('leaves the networks as a rebuild would have made them, whatever breaks and is mended', () => {
    let skipped = 0;
    let rebuilt = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const { sim, rng, buildings } = base(seed);
      sim.step();
      sim.commit();
      for (let round = 0; round < 150; round++) {
        const e = buildings[rng.int(buildings.length)];
        const bp = sim.blueprintOf(e)!;
        if (rng.int(3) === 0) sim.repairModules(e, 1_000_000);
        else sim.breakPart(e, rng.int(bp.parts.length));
        if (sim.powerDirty) {
          rebuilt++;
          sim.rebuildNetworks();
        } else {
          skipped++;
          const kept = shape(sim);
          sim.rebuildNetworks();
          expect(kept).toEqual(shape(sim));
        }
      }
    }
    expect(skipped).toBeGreaterThan(100);
    expect(rebuilt).toBeGreaterThan(20);
  });

  it('is not skipped when an antenna breaks', () => {
    const sim = new Simulation({ width: 64, height: 64, seed: 1 });
    const pylon = sim.blueprints.define(1, PYLON_CLASS.name, [...PYLON_CLASS.parts]);
    const solar = sim.blueprints.define(1, SOLAR_CLASS.name, [...SOLAR_CLASS.parts]);
    const p = sim.spawnStructure(pylon, 10, 10);
    const s = sim.spawnStructure(solar, 18, 10);
    sim.step();
    expect(sim.networkFor(s)).toBe(sim.networkFor(p));
    sim.breakPart(p, pylon.parts.indexOf('antenna.large'));
    expect(sim.powerDirty).toBe(true);
    sim.step();
    expect(sim.networkFor(s)).not.toBe(sim.networkFor(p));
  });
});
