import * as engine from '@wst/engine';
import { describe, expect, it } from 'vitest';
import { Clusters, CLUSTER_BELOW } from '../src/gfx/lod/cluster';
import { iconMesh, iconOf, iconSvg, type IconJob } from '../src/gfx/lod/icon';
import { FULL_FROM, groupScale, LodUnits, pickLevel, SIMPLE_FROM, VEHICLE_WEAR, type Level } from '../src/gfx/lod/pick';
import { buildSimpleModel } from '../src/gfx/lod/simple';
import { mesh, type Instance, type Mesh } from '../src/gfx/scene';
import type { UnitModel } from '../src/gfx/units/index';
import type { PieceKind } from '../src/gfx/units/kit';

const partsOf = (name: string): readonly string[] => classes.find((c) => c.name === name)!.parts;

const classes = Object.entries(engine as Record<string, unknown>)
  .filter(([name]) => name.endsWith('_CLASS'))
  .map(([name, c]) => ({ name, parts: (c as { parts: readonly string[] }).parts }));

const triangles = (parts: readonly string[]): number => {
  const model = buildSimpleModel(parts);
  return model.pieces.reduce((n, p) => n + p.mesh.count, model.hull.count) / 3;
};

describe('simple models', () => {
  it('stay within their triangle budgets for every stock class', () => {
    const over = classes
      .map(({ name, parts }) => ({ name, n: triangles(parts), budget: parts.includes('frame.large') || parts.some((p) => /^frame\.(l|t|u|h|plus)$/.test(p)) ? 400 : 200 }))
      .filter((c) => c.n >= c.budget);
    expect(classes.length).toBeGreaterThan(30);
    expect(over).toEqual([]);
  });
});

describe('icons', () => {
  const armed = (weapon: string): string[] => ['chassis.medium', 'cpu.basic', 'motor.small', weapon];
  const jobs: string[][] = [
    ...['gun.light', 'gun.cannon', 'laser.beam', 'howitzer.lob', 'flak.cannon', 'tesla.coil', 'flame.projector', 'rail.gun', 'ion.gun'].map(armed),
    ...['cargo.bay', 'build.arm', 'repair.beam', 'sensor.short', 'radar.pulse', 'shield.emitter', 'hangar.bay', 'factory.light', 'solar.panel', 'antenna.large'].map(armed),
    ['chassis.medium', 'cpu.basic', 'motor.small', 'missile.medium'],
    ['frame.small', 'charger.pad'],
    ['frame.small'],
    ['frame.medium', 'battery.bank', 'battery.bank'],
    ['frame.large', 'factory.light', 'silo'],
  ];

  it('differ for different jobs', () => {
    const seen = new Map<string, IconJob>();
    for (const parts of jobs) {
      const icon = iconOf(parts);
      const glyph = JSON.stringify(icon.glyph.map((s) => ('points' in s ? [s.role, s.points.length] : [s.role, s.r])));
      const look = JSON.stringify([icon.frameKind, icon.glyph]);
      expect(seen.get(look), `${icon.job} looks like ${seen.get(look)} (${glyph})`).toBeUndefined();
      seen.set(look, icon.job);
    }
    expect(new Set(seen.values()).size).toBe(jobs.length);
  });

  it('draw every stock class as SVG and as a mesh', () => {
    for (const { parts } of classes) {
      expect(iconSvg(parts, 0x3b82f6)).toMatch(/^<svg [^]*#3b82f6[^]*<\/svg>$/);
      expect(iconSvg(parts, 0x3b82f6)).not.toContain('NaN');
      expect(iconMesh(parts).count).toBeGreaterThan(0);
    }
  });
});

describe('levels', () => {
  it('follow the thresholds', () => {
    expect(pickLevel(120)).toBe('full');
    expect(pickLevel(FULL_FROM)).toBe('full');
    expect(pickLevel(24)).toBe('simple');
    expect(pickLevel(SIMPLE_FROM - 1)).toBe('icon');
    expect(pickLevel(100, 'icon')).toBe('full');
    expect(pickLevel(3, 'full')).toBe('icon');
  });

  it('do not flicker about a threshold', () => {
    for (const threshold of [FULL_FROM, SIMPLE_FROM]) {
      let level: Level = pickLevel(threshold * 1.2);
      let switches = 0;
      for (let i = 0; i < 100; i++) {
        const next: Level = pickLevel(threshold * (i % 2 ? 1.03 : 0.97), level);
        if (next !== level) switches++;
        level = next;
      }
      expect(switches).toBe(0);
    }
  });

  it('build each model once and reuse the instances', () => {
    let added = 0;
    const units = new LodUnits({ add: () => added++, remove: () => {} });
    const parts = classes.find((c) => c.name === 'TANK_CLASS')!.parts;
    const frame = (level: Level): void => {
      units.begin(24, 0.35);
      units.unit(parts, 1, 1, 0, 1, level);
      units.unit([...parts], 2, 1, 0, 1, level);
    };
    frame('simple');
    const models = added, first = units.instances[0], count = units.count;
    frame('simple');
    expect([added, units.instances[0], units.count]).toEqual([models, first, count]);
    frame('icon');
    expect(added).toBe(models + 2); // the icon and the pointer
    units.begin(4, 0.35);
    units.unit(parts, 1, 1, 0, 1, 'icon');
    expect(units.count).toBe(1); // no pointer that far off
    units.begin(4, 0.35);
    units.group(parts, 1, 1, 0, 1, 7);
    expect(units.count).toBe(2);
  });
});

describe('clusters', () => {
  it('keep the total count, never mix owners and do not depend on anything but the input', () => {
    const run = (): { x: number; y: number; team: number; count: number; lead: number }[] => {
      const groups = new Clusters();
      groups.begin(CLUSTER_BELOW / 2);
      for (let i = 0; i < 500; i++) groups.add(i, (i * 37) % 128, (i * 91) % 96, i % 3, i % 5);
      groups.finish();
      return groups.list.slice(0, groups.count).map(({ x, y, team, count, lead }) => ({ x, y, team, count, lead }));
    };
    const groups = run();
    expect(groups.reduce((n, g) => n + g.count, 0)).toBe(500);
    for (const g of groups) expect(g.lead % 3).toBe(g.team);
    expect(groups.length).toBeLessThan(500);
    expect(run()).toEqual(groups);
  });
});

describe('stock icons that must not look alike', () => {
  const picture = (name: string): string => iconSvg(partsOf(name), 0x3b82f6);
  it.each([
    ['SOLAR_CLASS', 'WIND_CLASS', 'STEAM_CLASS'],
    ['SILO_CLASS', 'HARVESTER_CLASS'],
    ['SMOKE_CLASS', 'GUARDIAN_CLASS', 'SCOUT_CLASS', 'DART_CLASS'],
    ['RADAR_TOWER_CLASS', 'SPOTLIGHT_TOWER_CLASS', 'PYLON_CLASS', 'CHARGING_PAD_CLASS'],
    ['FLAK_TURRET_CLASS', 'POINT_DEFENCE_TOWER_CLASS'],
    ['HEAVY_FACTORY_CLASS', 'TITAN_WORKS_CLASS', 'BOT_ASSEMBLER_CLASS'],
  ])('%s and its neighbours', (...names) => {
    const glyphs = names.map((name) => JSON.stringify(iconOf(partsOf(name)).glyph));
    expect(new Set(names.map(picture)).size).toBe(names.length);
    expect(new Set(glyphs).size).toBe(names.length);
  });

  it('show the big guns', () => {
    expect(iconOf(partsOf('COLOSSUS_CLASS')).job).toBe('rotary');
    expect(iconOf(partsOf('JUGGERNAUT_CLASS')).job).toBe('siege');
  });
});

describe('group rules', () => {
  const group = (members: readonly [kind: number, building?: boolean][]) => {
    const groups = new Clusters();
    groups.begin(4);
    members.forEach(([kind, building], i) => groups.add(i, 1 + i * 0.01, 1, 7, kind, building));
    groups.finish();
    return groups.list.slice(0, groups.count);
  };

  it('shows the commonest kind when most are of it, however strong the rest', () => {
    const [g] = group([[2], [1], [1], [1]]);
    expect([g.count, g.mixed, g.kind, g.lead > 0]).toEqual([4, false, 1, true]);
  });

  it('is mixed otherwise', () => {
    expect(group([[1], [2], [1], [2]])[0].mixed).toBe(true);
    expect(group([[1], [2], [3]])[0].mixed).toBe(true);
  });

  it('never takes in a building', () => {
    const list = group([[1], [9, true], [1], [9, true]]);
    expect(list.map((g) => g.count)).toEqual([2, 1, 1]);
  });

  it('counts correctly across a grid line', () => {
    const groups = new Clusters();
    groups.begin(4);
    [[8.5, 1], [8.8, 2], [9.2, 2], [9.5, 2]].forEach(([x, kind], i) => groups.add(i, x, 1, 0, kind));
    groups.finish();
    expect(groups.count).toBe(1);
    expect([groups.list[0].count, groups.list[0].mixed, groups.list[0].kind]).toEqual([4, false, 2]);
  });

  it('joins groups on either side of a grid line left of the origin too', () => {
    const groups = new Clusters();
    groups.begin(4);
    [-9.5, -9.2, -8.8, -8.5].forEach((x, i) => groups.add(i, x, -4, 0, 1));
    groups.finish();
    expect(groups.count).toBe(1);
  });

  it('are clearly bigger than a single icon and grow a little', () => {
    expect(groupScale(1)).toBe(1);
    expect(groupScale(2)).toBeGreaterThan(1.3);
    expect(groupScale(20)).toBeGreaterThan(groupScale(5));
    expect(groupScale(500)).toBeLessThanOrEqual(2);
  });
});

describe('placing pieces', () => {
  const tri = (): Mesh => {
    const of = mesh((m) => m.face([[0, 0, 0], [10, 0, 0], [0, 10, 0]], [0, 0, 1], { colour: 0xffffff }));
    return { vertices: of.vertices.slice(), count: of.count };
  };
  const model = (kinds: readonly PieceKind[]): UnitModel => ({
    hull: tri(), glows: [], height: 80, pattern: 1, structure: false, flying: false,
    pieces: kinds.map((kind, i) => ({ kind, mesh: tri(), glows: [], pivot: [0, i % 2 ? 30 : -30, 40], group: (i % 2) as 0 | 1 })),
  });
  /** A scene that remembers what is in it. */
  const fake = () => {
    const live = new Map<number, { blur?: boolean; castShadow?: boolean }>();
    let id = 0;
    return { live, add: (_: Mesh, options: { blur?: boolean; castShadow?: boolean } = {}) => (live.set(id, options), id++), remove: (i: number) => void live.delete(i) };
  };
  const drawn = (units: LodUnits): Instance[] => units.instances.slice(0, units.count).map((i) => ({ ...i }));

  it('steps legs and never spins them', () => {
    const units = new LodUnits(fake(), { full: () => model(['leg', 'leg']) });
    const at = (spin: number, walk?: number) => {
      units.begin(48, 0.35);
      units.unit(['a'], 0, 0, 0, 1, 'full', 1, spin, { walk });
      return drawn(units).slice(1);
    };
    expect(at(0)).toEqual(at(3));
    expect(at(0).map((i) => i.heading)).toEqual([0, 0]);
    const stepping = at(0, 0.4);
    expect(stepping[0].heading).not.toBe(0);
    expect(stepping[0].z).toBeGreaterThan(at(0)[0].z);
  });

  it('shows a blur while rotors turn and blades when they stop', () => {
    const scene = fake();
    const units = new LodUnits(scene, { full: () => model(['rotor', 'blur']) });
    const shown = (stopped: boolean) => {
      units.begin(48, 0.35);
      units.unit(['a'], 0, 0, 0, 1, 'full', 0, 0, { stopped });
      return drawn(units).slice(1).map((i) => scene.live.get(i.model)!);
    };
    expect(shown(false).map((o) => [o.blur, o.castShadow])).toEqual([[true, false]]);
    expect(shown(true).map((o) => o.blur)).toEqual([false]);
    const plain = new LodUnits(fake(), { full: () => model(['rotor']) });
    plain.begin(48, 0.35);
    plain.unit(['a'], 0, 0, 0, 1, 'full');
    expect(plain.count).toBe(2);
  });

  it('builds by wear and seed only when seen, and passes the damage on', () => {
    const asked: string[] = [];
    const units = new LodUnits(fake(), { full: (_, wear) => (asked.push(wear ? `${wear.level}.${wear.seed}` : '0'), model([])) });
    units.begin(48, 0.35);
    for (const [damage, seed] of [[0, 1], [0.2, 2], [0.5, 1], [0.5, 5], [0.9, 2], [1, 3]]) units.unit(['a'], 0, 0, 0, 1, 'full', 0, 0, { damage, seed });
    // Every wreck of a design is the same bare hull, whatever its seed; a vehicle is marked half as much as it is hurt.
    expect(asked).toEqual(['0', '1.1', '2.2', '3.0']);
    expect(units.instances[2].damage).toBe(0.5 * VEHICLE_WEAR);
    units.begin(48, 0.35);
    units.unit(['a'], 0, 0, 0, 1, 'full');
    expect(units.instances[0].damage).toBe(0);
  });

  it('caches by what is broken and puts a building on every instance', () => {
    const asked: (number | undefined)[] = [];
    const units = new LodUnits(fake(), { full: (_, wear) => (asked.push(wear?.broken), model(['turret'])) });
    units.begin(48, 0.35);
    for (const broken of [0, 4, 4, 8, 0]) units.unit(['a', 'b', 'c', 'd'], 0, 0, 0, 1, 'full', 0, 0, { broken, built: 0.5 });
    expect(asked).toEqual([undefined, 4, 8]);
    expect(units.instances.slice(0, units.count).every((i) => i.built === 0.5)).toBe(true);
    units.begin(48, 0.35);
    units.unit(['a', 'b', 'c', 'd'], 0, 0, 0, 1, 'full');
    expect(units.instances.slice(0, units.count).every((i) => i.built === undefined && i.damage === 0)).toBe(true);
  });

  it('draws walls with their turrets and sites, and forgets them', () => {
    const scene = fake();
    const units = new LodUnits(scene);
    const parts = ['frame.small', 'gun.light'];
    units.begin(48, 0.35);
    units.wall(parts, 2, true, 0, 1, 1, 1, 'full');
    const armed = units.count;
    units.wall(parts, 2, true, 0, 2, 1, 1, 'full');
    units.site(parts, 3, 1, 1, 'full');
    expect(armed).toBeGreaterThan(1);
    expect(units.count).toBe(armed * 2 + 1);
    expect(scene.live.size).toBe(armed + 1);
    units.begin(48, 0.35);
    units.forget(parts);
    expect([scene.live.size, units.bytes]).toEqual([0, 0]);
  });

  it('frees models past the limit, but not those just drawn, and on forget', () => {
    const scene = fake();
    const one = model(['turret']);
    const size = one.hull.vertices.byteLength * 2;
    const units = new LodUnits(scene, { limit: size * 3, full: () => model(['turret']) });
    const draw = (...names: string[]) => {
      units.begin(48, 0.35);
      for (const n of names) units.unit([n], 0, 0, 0, 1, 'full');
    };
    draw('a', 'b', 'c', 'd', 'e');
    draw('e');
    expect(scene.live.size).toBe(10); // all drawn the frame before
    draw('e');
    expect(units.bytes).toBeLessThanOrEqual(size * 3);
    expect(scene.live.size).toBe(units.bytes / size * 2);
    units.begin(48, 0.35);
    units.forget(['e']);
    units.forget(['e']);
    const left = scene.live.size;
    draw('e');
    expect(scene.live.size).toBe(left + 2);
  });

  it('keeps simple units under budget with a wreck version', () => {
    for (const { name, parts } of classes) {
      const whole = buildSimpleModel(parts), wreck = buildSimpleModel(parts, true);
      expect(wreck.glows.length, name).toBe(0);
      expect(wreck.pieces.some((p) => p.kind === 'blur' || p.kind === 'rotor'), name).toBe(false);
      expect(whole.pieces.some((p) => p.kind === 'blur'), name).toBe(parts.includes('rotor') && !parts.includes('chassis.drone'));
    }
  });
});
