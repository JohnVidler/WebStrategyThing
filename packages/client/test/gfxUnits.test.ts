import { PARTS, STARTER_CLASSES } from '@wst/engine';
import { describe, expect, it } from 'vitest';
import { STRIDE } from '../src/mothership/builder';
import { MeshBuilder, mesh, type Point } from '../src/gfx/scene';
import { buildUnitModel, type UnitModel } from '../src/gfx/units';
import { addBuilding } from '../src/gfx/units/buildings';
import { addVehicle } from '../src/gfx/units/vehicle';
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

  it('does not fail on parts it does not know', () => {
    expect(() => buildUnitModel(['nothing.at.all'])).not.toThrow();
  });
});
