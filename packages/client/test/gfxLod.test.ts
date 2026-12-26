import * as engine from '@wst/engine';
import { describe, expect, it } from 'vitest';
import { Clusters, CLUSTER_BELOW } from '../src/gfx/lod/cluster';
import { iconMesh, iconOf, iconSvg, type IconJob } from '../src/gfx/lod/icon';
import { FULL_FROM, LodUnits, pickLevel, SIMPLE_FROM, type Level } from '../src/gfx/lod/pick';
import { buildSimpleModel } from '../src/gfx/lod/simple';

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
    const units = new LodUnits({ add: () => added++ });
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
    units.badge(7);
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
