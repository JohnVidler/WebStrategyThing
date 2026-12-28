import { describe, expect, it } from 'vitest';
import {
  CHARGING_PAD_CLASS,
  DOME_CLASS,
  FeatureKind,
  GENERATION_SCALE,
  MAX_TRANSMISSION_LOSS,
  PYLON_CLASS,
  Rng,
  SOLAR_CLASS,
  SOLAR_GENERATION_MULTIPLIER,
  STARTER_CLASSES,
  STEAM_CLASS,
  STEAM_GENERATION_MULTIPLIER,
  STORAGE_CLASS,
  STORAGE_DISCHARGE_FRACTION,
  STORAGE_RESERVE_FRACTION,
  share,
  Simulation,
  StorageMode,
  TRANSMISSION_LOSS_PER_TILE,
  WIND_CLASS,
  WIND_GENERATION_MULTIPLIER,
  type PowerTopology,
} from '../src';
import { powerSystem } from '../src/game/systems';

/*
 * The power step works in buffers it keeps from tick to tick. It has to move exactly the energy the version below did,
 * which built fresh lists for every network every tick (kept here as it was).
 */

const reserveOf = (capacity: number): number => Math.max(1, Math.ceil(capacity * STORAGE_RESERVE_FRACTION));

/** True for a building that spends its own store on something other than a script: pads, factories, builders, repair and shields. */
function drawsPower(s: ReturnType<Simulation['stats']>): boolean {
  return s.chargeRate > 0 || s.factoryUse > 0 || s.builderUse > 0 || s.repairUse > 0 || s.shield !== null || s.radioUse > 0 || s.laserUse > 0 || s.sensorUse > 0 || s.radarMaxEnergy > 0;
}

function oldShare(total: number, wants: readonly number[]): number[] {
  const sum = wants.reduce((a, b) => a + b, 0);
  if (sum <= 0 || total <= 0) return wants.map(() => 0);
  if (total >= sum) return [...wants];
  const grants = wants.map((w) => Math.floor((total * w) / sum));
  let left = total - grants.reduce((a, b) => a + b, 0);
  for (let i = 0; i < grants.length && left > 0; i++) {
    if (grants[i] < wants[i]) {
      grants[i]++;
      left--;
    }
  }
  return grants;
}

function oldRouteEnergy(
  topo: Pick<PowerTopology, 'bridges' | 'routes'>,
  used: number[],
  supply: readonly number[],
  want: readonly number[],
): { got: number[]; gave: number[] } {
  const { bridges, routes } = topo;
  const got = supply.map(() => 0);
  const gave = supply.map(() => 0);
  const left = [...supply];
  const need = [...want];
  const take = (t: number, s: number, amount: number): void => {
    got[t] += amount;
    gave[s] += amount;
    left[s] -= amount;
    need[t] -= amount;
  };
  /** Serves up to `target` of cluster t's need: from itself, then from the nearest clusters. */
  const serve = (t: number, target: number): void => {
    const local = Math.min(target, left[t]);
    take(t, t, local);
    target -= local;
    if (bridges.length === 0) return;
    const { order, via } = routes[t];
    for (let n = 1; n < order.length && target > 0; n++) {
      const s = order[n];
      if (left[s] <= 0) continue;
      // Free capacity along the way from s to t.
      let free = Math.min(target, left[s]);
      for (let c = s; c !== t; ) {
        const br = bridges[via[c]];
        free = Math.min(free, br.cap - used[via[c]]);
        c = br.a === c ? br.b : br.a;
      }
      if (free <= 0) continue;
      for (let c = s; c !== t; ) {
        const br = bridges[via[c]];
        used[via[c]] += free;
        c = br.a === c ? br.b : br.a;
      }
      take(t, s, free);
      target -= free;
    }
  };
  const targets = oldShare(supply.reduce((a, b) => a + b, 0), want);
  for (let t = 0; t < need.length; t++) if (targets[t] > 0) serve(t, targets[t]);
  if (bridges.length > 0) for (let t = 0; t < need.length; t++) if (need[t] > 0 && left.some((l) => l > 0)) serve(t, need[t]);
  return { got, gave };
}

function oldPowerSystem(sim: Simulation): void {
  if (sim.powerDirty) sim.rebuildNetworks();
  const sun = sim.solarNow();
  const air = sim.windNow();
  const store = sim.energy.f.amount;
  for (const net of sim.networks) {
    let generated = 0;
    const efficiency = 1 - Math.min(MAX_TRANSMISSION_LOSS, net.linkTiles * TRANSMISSION_LOSS_PER_TILE);
    // Indices into net.members.
    const normal: number[] = [];
    const normalRoom: number[] = [];
    const charging: number[] = [];
    const chargingRoom: number[] = [];
    const discharging: number[] = [];
    const gen = net.members.map(() => 0);
    const flow = (net.flow = net.members.map(() => 0));
    for (let i = 0; i < net.members.length; i++) {
      const b = net.members[i];
      if (!sim.world.isAlive(b) || sim.isSite(b)) continue; // sites only carry links
      const s = sim.stats(b);
      // Output is in 1/GENERATION_SCALE energy; the fraction left over carries to the next tick.
      const unit = 100 * GENERATION_SCALE;
      // Transmission loss is taken off the exact output, before the whole-energy floor, so a small generator is not
      // rounded down a second time (the carry is already after loss, so it is not taxed again).
      const total =
        (s.solar * sun * SOLAR_GENERATION_MULTIPLIER +
          s.wind * air * WIND_GENERATION_MULTIPLIER +
          (s.steam > 0 ? (s.steam * Math.min(sim.ventsUnder[b] ?? 0, s.steamTurbines) * 100 * STEAM_GENERATION_MULTIPLIER) / s.steamTurbines : 0)) *
          efficiency +
        (sim.genCarry[b] ?? 0);
      gen[i] = Math.floor(total / unit);
      sim.genCarry[b] = total - gen[i] * unit;
      generated += gen[i];
      const room = s.energyCapacity - store[b];
      // Below a small floor a store takes part as a normal consumer whatever its mode: a store
      // left in DISCHARGE or HOLD that ran dry could never power its CPU to switch back.
      const starving = store[b] < reserveOf(s.energyCapacity);
      let mode = starving ? StorageMode.Normal : sim.storage.f.mode[b];
      // A store that only holds energy (no pad, factory, builder, shield or the like drawing on it) fills from what the
      // working buildings leave, like a store in charge mode. Otherwise a few big empty batteries share the supply by
      // their room and starve the pads and factories beside them for as long as they take to fill.
      if (mode === StorageMode.Normal && !starving && !drawsPower(s)) mode = StorageMode.Charge;
      switch (mode) {
        case StorageMode.Charge:
          charging.push(i);
          chargingRoom.push(room);
          break;
        case StorageMode.Discharge:
          discharging.push(i);
          break;
        case StorageMode.Hold:
          break;
        default:
          normal.push(i);
          normalRoom.push(room);
      }
    }
    const demand = normalRoom.reduce((a, b) => a + b, 0);
    const m = net.members;
    // Energy moves freely inside a cluster (short links); long antenna links between clusters are capped.
    const K = net.clusters;
    const cl = net.clusterOf;
    const perCluster = (): number[] => new Array(K).fill(0);
    /** Positions in `list` grouped by cluster of the member each refers to. */
    const bucket = (list: readonly number[]): number[][] => {
      const out: number[][] = Array.from({ length: K }, () => []);
      list.forEach((i, k) => out[cl[i]].push(k));
      return out;
    };
    const normalK = bucket(normal);
    const chargingK = bucket(charging);
    const bridgeFlow = net.bridges.map(() => 0);
    const genK = perCluster();
    gen.forEach((g, i) => (genK[cl[i]] += g));
    const demandK = normalK.map((ks) => ks.reduce((t, k) => t + normalRoom[k], 0));
    const first = oldRouteEnergy(net, bridgeFlow, genK, demandK);
    // Storage in discharge mode covers what generation could not deliver.
    const shortK = demandK.map((d, c) => d - first.got[c]);
    const availK = perCluster();
    const avail = discharging.map((i) => {
      const cap = sim.stats(m[i]).energyCapacity;
      const give = Math.max(0, store[m[i]] - reserveOf(cap)); // keep enough to run the CPU
      const a = Math.min(give, Math.ceil(cap * STORAGE_DISCHARGE_FRACTION));
      availK[cl[i]] += a;
      return a;
    });
    const second = oldRouteEnergy(net, bridgeFlow, availK, shortK);
    const takeK = [...second.gave];
    discharging.forEach((i, k) => {
      const take = Math.min(takeK[cl[i]], avail[k]);
      takeK[cl[i]] -= take;
      store[m[i]] -= take;
      flow[i] -= take;
    });
    let delivered = 0;
    for (let c = 0; c < K; c++) {
      const ks = normalK[c];
      oldShare(first.got[c] + second.got[c], ks.map((k) => normalRoom[k])).forEach((g, j) => {
        const i = normal[ks[j]];
        store[m[i]] += g;
        flow[i] += g;
        delivered += g;
      });
    }
    // Whatever generation is left tops up storage in charge mode.
    const leftK = genK.map((g, c) => g - first.gave[c]);
    const chargeK = chargingK.map((ks) => ks.reduce((t, k) => t + chargingRoom[k], 0));
    const third = oldRouteEnergy(net, bridgeFlow, leftK, chargeK);
    for (let c = 0; c < K; c++) {
      const ks = chargingK[c];
      oldShare(third.got[c], ks.map((k) => chargingRoom[k])).forEach((g, j) => {
        const i = charging[ks[j]];
        store[m[i]] += g;
        flow[i] += g;
      });
      // Generators gave what was used beyond the discharged energy, in proportion to their output.
      const givers = net.byCluster[c];
      oldShare(first.gave[c] + third.gave[c], givers.map((i) => gen[i])).forEach((g, k) => (flow[givers[k]] -= g));
    }

    net.supply = generated;
    net.delivered = delivered;
    net.demand = demand;
    net.stored = 0;
    net.capacity = 0;
    for (const b of net.members) {
      if (!sim.world.isAlive(b) || sim.isSite(b)) continue;
      net.stored += store[b];
      net.capacity += sim.stats(b).energyCapacity;
    }
  }
}

function base(seed: number) {
  const sim = new Simulation({ width: 96, height: 96, seed });
  const rng = new Rng(seed);
  const classes = [SOLAR_CLASS, SOLAR_CLASS, WIND_CLASS, STORAGE_CLASS, STORAGE_CLASS, CHARGING_PAD_CLASS, PYLON_CLASS, STEAM_CLASS, DOME_CLASS, ...STARTER_CLASSES.filter((c) => c.name.endsWith('Factory') || c.name.endsWith('Turret'))];
  const buildings: number[] = [];
  for (const owner of [1, 2]) {
    const bps = classes.map((c) => sim.blueprints.define(owner, c.name, [...c.parts]));
    for (let i = 0; i < 90; i++) {
      const bp = bps[rng.int(bps.length)];
      const x = (owner === 1 ? 2 : 48) + rng.int(40);
      const y = 2 + rng.int(88);
      try {
        if (bp.stats.steam > 0) sim.spawnFeature(FeatureKind.Vent, x, y);
        buildings.push(sim.spawnStructure(bp, x, y, 1, rng.int(8) !== 0));
      } catch {
        /* taken */
      }
    }
  }
  return { sim, rng, buildings };
}

/** Changes the same things in a base each time it is called with the same generator state. */
function disturb({ sim, rng, buildings }: ReturnType<typeof base>): void {
  for (let i = 0; i < 25; i++) {
    const e = buildings[rng.int(buildings.length)];
    if (!sim.world.isAlive(e)) continue;
    const cap = sim.stats(e).energyCapacity;
    switch (rng.int(8)) {
      case 0:
        sim.storage.f.mode[e] = rng.int(4);
        break;
      case 1:
        sim.breakPart(e, rng.int(sim.blueprintOf(e)!.parts.length)); // a lost battery leaves more stored than there is room for
        break;
      case 2:
        sim.repairModules(e, 1_000_000);
        break;
      case 3:
        if (rng.int(4) === 0) sim.destroyEntity(e);
        break;
      default:
        sim.energy.f.amount[e] = rng.int(3) === 0 ? 0 : rng.int(cap + 1);
    }
  }
}

describe('the power step', () => {
  it('moves the same energy as it did with fresh lists each tick', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const kept = base(seed);
      const fresh = base(seed);
      let bridged = 0;
      for (let tick = 0; tick < 120; tick++) {
        disturb(kept);
        disturb(fresh);
        powerSystem(kept.sim);
        oldPowerSystem(fresh.sim);
        kept.sim.tick += 7; // through the day and its winds
        fresh.sim.tick += 7;
        const state = (b: ReturnType<typeof base>) => ({
          energy: b.buildings.map((e) => b.sim.energy.f.amount[e]),
          carry: b.buildings.map((e) => b.sim.genCarry[e]),
          networks: b.sim.networks.map((n) => [n.supply, n.demand, n.delivered, n.stored, n.capacity, [...n.flow]]),
        });
        expect(state(kept)).toEqual(state(fresh));
        bridged += kept.sim.networks.filter((n) => n.bridges.length > 0).length;
      }
      expect(bridged).toBeGreaterThan(0);
    }
  }, 60_000);

  it('shares out as before', () => {
    const rng = new Rng(3);
    for (let i = 0; i < 2000; i++) {
      const wants = Array.from({ length: rng.int(8) }, () => rng.int(60) - 5);
      const total = rng.int(200) - 10;
      expect(share(total, wants)).toEqual(oldShare(total, wants));
    }
  });
});
