import { PARTS, STARTER_CLASSES, maxWeapons } from '@wst/engine';
import { describe, expect, it } from 'vitest';
import { STRIDE } from '../src/mothership/builder';
import { MeshBuilder, mesh, type Point } from '../src/gfx/scene';
import { buildUnitModel, ownerShown, type UnitModel } from '../src/gfx/units';
import { addBuilding } from '../src/gfx/units/buildings';
import { addVehicle } from '../src/gfx/units/vehicle';
import type { Wear } from '../src/gfx/units/kit';
import { buildSimpleModel } from '../src/gfx/lod/simple';
import { muzzleOf } from '../src/gfx/units/weapons';
import { MOUNT, looseParts, type Survey } from '../src/gfx/units/damage';
import { groupsOf, piecesOf, type Piece } from './shipPieces';

/** The designs the style review covers. */
const COVERED = ['Scout', 'Harvester', 'Tank', 'Walker', 'Hawk', 'Skimmer', 'Colossus', 'Light Factory', 'Laser Turret', 'Solar Array', 'HQ'];

function points(model: UnitModel): Point[] {
  const all: Point[] = [];
  for (const { mesh: of, pivot } of [{ mesh: model.hull, pivot: [0, 0, 0] }, ...model.pieces]) {
    const view = new DataView(of.vertices.buffer, of.vertices.byteOffset);
    for (let i = 0; i < of.count; i++) all.push([0, 1, 2].map((k) => view.getFloat32(i * STRIDE + k * 4, true) + pivot[k]) as unknown as Point);
  }
  return all;
}

const triangles = (model: UnitModel): number => model.pieces.reduce((n, p) => n + p.mesh.count, model.hull.count) / 3;

/** The groups that hang together, with the moving pieces put on their pivots. */
function groups(parts: readonly string[], structure: boolean, wear?: Wear): number {
  const moved: { pivot: Point; build: (m: MeshBuilder) => void }[] = [];
  const piece = (_: unknown, pivot: Point, build: (m: MeshBuilder, g: []) => void): number => moved.push({ pivot, build: (p) => build(p, []) });
  // A damaged vehicle loses what the whole one is noted to have.
  const survey: Survey = { trim: [], owner: 0 };
  if (!structure && wear) {
    mesh((m) => addVehicle({ m, glows: [], piece: () => {} }, parts, survey));
    survey.owner = ownerShown(buildUnitModel(parts));
  }
  const all: Piece[] = piecesOf(() => mesh((m) => (structure ? addBuilding({ m, glows: [], wear, piece }, parts) : addVehicle({ m, glows: [], wear, piece }, parts, undefined, survey))));
  for (const { pivot, build } of moved) {
    for (const p of piecesOf(() => mesh(build))) {
      const shift = (v: readonly number[]): number[] => v.map((x, i) => x + pivot[i]);
      all.push({ kind: p.kind, points: p.points.map(shift), min: shift(p.min), max: shift(p.max) });
    }
  }
  return groupsOf(all, 3).length;
}

describe('unit models', () => {
  it('builds every stock design, with finite points and nothing under the ground', () => {
    for (const cls of STARTER_CLASSES) {
      const model = buildUnitModel(cls.parts);
      const all = points(model);
      expect(all.length, cls.name).toBeGreaterThan(0);
      expect(all.every((p) => p.every(Number.isFinite)), cls.name).toBe(true);
      expect(Math.min(...all.map((p) => p[2])), cls.name).toBeGreaterThanOrEqual(-1);
    }
  });

  it('keeps the covered designs within their triangle budgets', () => {
    for (const name of COVERED) {
      const cls = STARTER_CLASSES.find((c) => c.name === name)!;
      const frame = PARTS[cls.parts[0]];
      const budget = frame.structure ? ((frame.footprint ?? 1) >= 2 ? 4000 : 2000) : [1500, 1800, 2800, 3000, 3500, 4000][frame.size ?? 0];
      expect(triangles(buildUnitModel(cls.parts)), name).toBeLessThanOrEqual(budget);
    }
  });

  it('leaves no piece of a covered design floating', () => {
    for (const name of COVERED) {
      const cls = STARTER_CLASSES.find((c) => c.name === name)!;
      expect(groups(cls.parts, PARTS[cls.parts[0]].structure === true), name).toBe(1);
    }
  });

  it('shows every module fitted', () => {
    const bare = ['chassis.heavy', 'cpu.basic', 'motor.large'];
    const size = (parts: readonly string[]): number => triangles(buildUnitModel(parts));
    for (const id of ['gun.cannon', 'laser.beam', 'missile.medium', 'sensor.short', 'radar.pulse', 'armor.plate', 'cargo.bay', 'battery.cell', 'build.arm', 'repair.beam', 'shield.emitter', 'light.spot']) {
      expect(size([...bare, id]), id).toBeGreaterThan(size(bare));
    }
  });

  it('builds any legal vehicle a player can design, on the ground or above it and within budget', () => {
    let seed = 20261226;
    const random = (n: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.floor((seed / 0x100000000) * n);
    };
    const pick = <T>(of: readonly T[]): T => of[random(of.length)];
    const all = Object.values(PARTS);
    const chassis = all.filter((p) => p.slot === 'chassis' && !p.structure);
    for (let n = 0; n < 600; n++) {
      const frame = chassis[n % chassis.length];
      const fits = all.filter((p) => !p.structureOnly && (frame.size ?? 0) >= (p.minSize ?? 0));
      const parts = [frame.id, pick(fits.filter((p) => p.slot === 'motor')).id];
      const weapons = fits.filter((p) => p.slot === 'weapon');
      const modules = fits.filter((p) => !['chassis', 'motor', 'weapon'].includes(p.slot));
      // Half of them filled to the last slot, a few with one module many times over.
      const slots = n % 2 ? frame.slots! - 1 : 1 + random(frame.slots! - 1);
      const guns = random(Math.min(maxWeapons(frame), slots) + 1);
      for (let i = 0; i < guns; i++) parts.push(pick(weapons).id);
      const same = n % 7 === 0 ? pick(modules).id : undefined;
      for (let i = parts.length - 2; i < slots; i++) parts.push(same ?? pick(modules).id);
      const model = buildUnitModel(parts);
      const at = points(model);
      const name = parts.join(' ');
      expect(at.every((p) => p.every(Number.isFinite)), name).toBe(true);
      expect(at.reduce((low, p) => Math.min(low, p[2]), 0), name).toBeGreaterThanOrEqual(-1);
      expect(triangles(model), name).toBeLessThanOrEqual([2000, 2000, 3000, 3000, 5000, 5000][frame.size!]);
    }
  }, 30_000);

  it('gives each leg its own piece, in two groups that take turns', () => {
    for (const legs of ['legs.light', 'legs.heavy']) {
      const pieces = buildUnitModel(['chassis.medium', 'cpu.basic', legs]).pieces.filter((p) => p.kind === 'leg');
      expect(pieces.length).toBe(4);
      expect(pieces.filter((p) => p.group === 0).length).toBe(2);
    }
  });

  it('leaves no piece floating on any chassis and drive', () => {
    for (const frame of Object.values(PARTS).filter((p) => p.slot === 'chassis' && !p.structure)) {
      for (const drive of Object.values(PARTS).filter((p) => p.slot === 'motor' && (frame.size ?? 0) >= (p.minSize ?? 0))) {
        expect(groups([frame.id, 'cpu.basic', drive.id], false), `${frame.id} ${drive.id}`).toBe(1);
      }
    }
  });

  it('has muzzles for every weapon, in lengths of the turret size', () => {
    for (const { id } of Object.values(PARTS).filter((p) => p.slot === 'weapon')) {
      const [first] = muzzleOf(id, 10);
      expect(first.every(Number.isFinite), id).toBe(true);
      expect(muzzleOf(id, 20)[0][2], id).toBeCloseTo(first[2] * 2);
    }
  });

  it('does not fail on parts it does not know', () => {
    expect(() => buildUnitModel(['nothing.at.all'])).not.toThrow();
  });
});

describe('damaged vehicles', () => {
  const LEVELS = [0, 1, 2, 3] as const;
  const budget = (parts: readonly string[]): number => [2000, 2000, 3000, 3000, 5000, 5000][PARTS[parts[0]].size!];
  const designs = ((): string[][] => {
    let seed = 7;
    const random = (n: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.floor((seed / 0x100000000) * n);
    };
    const all = Object.values(PARTS);
    const chassis = all.filter((p) => p.slot === 'chassis' && !p.structure);
    return [...Array(60).keys()].map((n) => {
      const frame = chassis[n % chassis.length];
      const fits = all.filter((p) => !p.structureOnly && (frame.size ?? 0) >= (p.minSize ?? 0));
      const pick = (of: typeof fits): string => of[random(of.length)].id;
      const parts = [frame.id, pick(fits.filter((p) => p.slot === 'motor'))];
      const slots = n % 2 ? frame.slots! - 1 : 1 + random(frame.slots! - 1);
      const guns = random(Math.min(maxWeapons(frame), slots) + 1);
      for (let i = 0; i < guns; i++) parts.push(pick(fits.filter((p) => p.slot === 'weapon')));
      while (parts.length - 2 < slots) parts.push(pick(fits.filter((p) => !['chassis', 'motor', 'weapon'].includes(p.slot))));
      return parts;
    });
  })();

  it('builds any design at every level and seed, finite, within budget and above the ground', () => {
    for (const parts of designs) {
      for (const level of [1, 2, 3] as const) {
        for (const seed of [0, 1, 2, 3]) {
          const model = buildUnitModel(parts, { level, seed });
          const at = points(model);
          const name = `${parts.join(' ')} level ${level} seed ${seed}`;
          expect(at.every((p) => p.every(Number.isFinite)), name).toBe(true);
          expect(at.reduce((low, p) => Math.min(low, p[2]), 0), name).toBeGreaterThanOrEqual(-1);
          expect(triangles(model), name).toBeLessThanOrEqual(budget(parts));
        }
      }
    }
  }, 60_000);

  it('gives the same mesh for the same seed, and a different one for another level', () => {
    for (const parts of designs.slice(0, 12)) {
      for (const level of LEVELS) {
        const [a, b] = [0, 1].map(() => buildUnitModel(parts, { level, seed: 2 }));
        expect(Buffer.compare(a.hull.vertices, b.hull.vertices), `${parts.join(' ')} ${level}`).toBe(0);
      }
      expect(Buffer.compare(buildUnitModel(parts, { level: 1, seed: 2 }).hull.vertices, buildUnitModel(parts).hull.vertices)).not.toBe(0);
    }
  });

  it('keeps the pieces and pivots from whole to badly damaged, and has none on a wreck', () => {
    const shape = (model: UnitModel): unknown => model.pieces.map((p) => [p.kind, p.pivot, p.group, p.muzzles]);
    for (const parts of designs) {
      const whole = shape(buildUnitModel(parts));
      for (const seed of [0, 1, 2, 3]) {
        for (const level of [1, 2] as const) expect(shape(buildUnitModel(parts, { level, seed })), parts.join(' ')).toEqual(whole);
        const wreck = buildUnitModel(parts, { level: 3, seed });
        expect([wreck.pieces, wreck.glows]).toEqual([[], []]);
      }
    }
  }, 60_000);

  it('leaves no piece of a damaged stock vehicle floating', () => {
    const loose: string[] = [];
    for (const cls of STARTER_CLASSES.filter((c) => !PARTS[c.parts[0]].structure)) {
      for (const level of [1, 2, 3] as const) {
        for (const seed of [0, 1, 2, 3]) {
          const n = groups(cls.parts, false, { level, seed });
          if (n !== 1) loose.push(`${cls.name} level ${level} seed ${seed}: ${n}`);
        }
      }
    }
    expect(loose).toEqual([]);
  }, 120_000);

  const vehicles = STARTER_CLASSES.filter((c) => !PARTS[c.parts[0]].structure);
  /** Every triangle of a model, as its bytes and what it is part of, except the empty mounts. */
  function faces(model: UnitModel): Map<string, number> {
    const all = new Map<string, number>();
    for (const { mesh: of, on } of [{ mesh: model.hull, on: '' }, ...model.pieces.map((p) => ({ mesh: p.mesh, on: `${p.kind} ${p.pivot.join()}` }))]) {
      const bytes = Buffer.from(of.vertices.buffer, of.vertices.byteOffset, of.vertices.byteLength);
      for (let i = 0; i < of.count; i += 3) {
        const at = i * STRIDE;
        if (bytes.readUIntBE(at + 20, 3) === MOUNT) continue;
        const key = on + bytes.toString('base64', at, at + 3 * STRIDE);
        all.set(key, (all.get(key) ?? 0) + 1);
      }
    }
    return all;
  }
  /** The triangles of `of` that `other` has not got. */
  const without = (of: Map<string, number>, other: Map<string, number>): string[] => [...of].filter(([key, n]) => n > (other.get(key) ?? 0)).map(([key]) => key);

  it('takes each broken module off and moves nothing else', () => {
    // Drawn only as part of a twin, or past what a deck has room for, or inside the hull: nothing to take off.
    const unseen: string[] = [];
    for (const cls of vehicles) {
      const whole = faces(buildUnitModel(cls.parts));
      cls.parts.forEach((id, i) => {
        if (PARTS[id].slot === 'chassis') return;
        const damaged = faces(buildUnitModel(cls.parts, { level: 0, seed: 0, broken: 2 ** i }));
        expect(without(damaged, whole).length, `${cls.name} ${id} adds`).toBe(0);
        if (!without(whole, damaged).length) unseen.push(`${cls.name} ${id}`);
      });
    }
    expect(unseen).toEqual([]);
  }, 120_000);

  it('keeps the rest of the modules when one is broken', () => {
    const parts = ['chassis.heavy', 'cpu.basic', 'motor.large', 'gun.cannon', 'sensor.short', 'radar.pulse', 'battery.cell'];
    const whole = faces(buildUnitModel(parts));
    const lost = parts.map((id, i) => (i < 3 ? [] : without(whole, faces(buildUnitModel(parts, { level: 0, seed: 0, broken: 2 ** i })))));
    // What one takes with it is its own.
    for (let a = 3; a < parts.length; a++) for (let b = a + 1; b < parts.length; b++) expect(lost[a].filter((f) => lost[b].includes(f)), `${parts[a]} ${parts[b]}`).toEqual([]);
  });

  it('never has more to draw than the whole one, save for a few mounts', () => {
    for (const parts of [...vehicles.map((c) => c.parts), ...designs]) {
      const whole = triangles(buildUnitModel(parts));
      for (const level of LEVELS) {
        for (const broken of [0, 0b11 << 3, 0xffffffff]) expect(triangles(buildUnitModel(parts, { level, seed: 1, broken })), `${parts.join(' ')} ${level} ${broken}`).toBeLessThanOrEqual(whole + 160);
      }
    }
  }, 120_000);

  it('loses trim at level 1, the same and more at level 2, and keeps half the owner colour', () => {
    for (const cls of vehicles) {
      const model = buildUnitModel(cls.parts);
      const whole = faces(model), owner = ownerShown(model);
      for (const seed of [0, 1, 2, 3]) {
        const [one, two] = ([1, 2] as const).map((level) => without(whole, faces(buildUnitModel(cls.parts, { level, seed }))));
        const name = `${cls.name} seed ${seed}`;
        expect(one.length, name).toBeGreaterThan(0);
        expect(two.length, name).toBeGreaterThan(one.length);
        expect(ownerShown(buildUnitModel(cls.parts, { level: 2, seed })), name).toBeGreaterThanOrEqual(owner / 2);
      }
    }
  }, 120_000);

  it('gives every vehicle rotor a blur disc on its own pivot', () => {
    const pieces = buildUnitModel(STARTER_CLASSES.find((c) => c.name === 'Hawk')!.parts).pieces;
    const rotors = pieces.filter((p) => p.kind === 'rotor');
    expect(rotors.length).toBe(4);
    expect(pieces.filter((p) => p.kind === 'blur').map((p) => p.pivot)).toEqual(rotors.map((p) => p.pivot));
  });

  it('throws off three to six finite pieces', () => {
    for (const parts of designs) {
      const loose = looseParts(parts, 3);
      expect(loose.length, parts.join(' ')).toBeGreaterThanOrEqual(3);
      expect(loose.length).toBeLessThanOrEqual(6);
      expect(loose.every((m) => m.count > 0 && m.count <= 600), parts.join(' ')).toBe(true);
      expect(looseParts(parts, 3).map((m) => m.count)).toEqual(loose.map((m) => m.count));
    }
  });

  it('throws off the very modules that broke', () => {
    const parts = ['chassis.medium', 'cpu.basic', 'motor.small', 'gun.cannon', 'radar.pulse'];
    // Losing health alone throws the same few bits of trim whatever modules there are.
    expect(looseParts(parts, 1, 0, true).length).toBe(looseParts(parts.slice(0, 2), 1, 0, true).length);
    expect(looseParts(parts, 1, 1 << 3).length).toBe(1);
    expect(looseParts(parts, 1, (1 << 2) | (1 << 3) | (1 << 4)).length).toBe(3);
  });

  it('drops a broken gun at the simple level too', () => {
    const parts = ['chassis.medium', 'cpu.basic', 'motor.small', 'gun.cannon'];
    const gun = (broken: number): number => buildSimpleModel(parts, false, broken).pieces.find((p) => p.kind === 'turret')!.mesh.count;
    expect(gun(1 << 3)).toBeLessThan(gun(0));
  });
});
