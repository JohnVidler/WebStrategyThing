import { PARTS, STARTER_CLASSES, maxWeapons } from '@wst/engine';
import { describe, expect, it } from 'vitest';
import { STRIDE } from '../src/mothership/builder';
import { MeshBuilder, mesh, type Point } from '../src/gfx/scene';
import { buildUnitModel, type UnitModel } from '../src/gfx/units';
import { addBuilding } from '../src/gfx/units/buildings';
import { addVehicle } from '../src/gfx/units/vehicle';
import { muzzleOf } from '../src/gfx/units/weapons';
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
function groups(parts: readonly string[], structure: boolean): number {
  const moved: { pivot: Point; build: (m: MeshBuilder) => void }[] = [];
  const all: Piece[] = piecesOf(() => mesh((m) => (structure ? addBuilding : addVehicle)({ m, glows: [], piece: (_, pivot, build) => moved.push({ pivot, build: (p) => build(p, []) }) }, parts)));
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
