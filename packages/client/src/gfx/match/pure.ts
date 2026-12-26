/**
 * The sums of the match view (`view.ts`) that need no graphics: how the 2D sprites' state turns into a model's, where
 * heights and muzzles land on the screen, and the pieces thrown off damaged units. Testable in Node.
 */
import type { UnitModel } from '../units/index';

/** The view's tilt: how far up the screen a tile of height moves a point. */
export const TILT = 0.35;

/** A sprite's rotation (0 is up) as a model heading (0 is right). */
export const headingOf = (rotation: number): number => rotation - Math.PI / 2;

/** Screen px a point `height` tiles up is drawn above its ground point. */
export const liftPx = (height: number, scale: number): number => height * TILT * scale;

/** Health as the scene's `damage`: 0 whole, and short of 1 while it lives (1 is the dead wreck). */
export function damageOf(hp: number, max: number): number {
  if (max <= 0) return 0;
  return Math.min(0.98, Math.max(0, 1 - hp / max));
}

/** How much of a building under construction stands, from its progress in percent: never quite nothing. */
export const builtOf = (percent: number): number => Math.min(1, Math.max(0.08, percent / 100));

/** What a design's model tells the effects drawn over it, tiles. */
export interface Anchors {
  /** The highest point. */
  readonly height: number;
  /** Where the gun turns, in the model's own frame; undefined without a turret. */
  readonly pivot: { readonly x: number; readonly y: number; readonly z: number } | undefined;
  /** The barrel's end: how far along the gun from the pivot, and how high above the ground. */
  readonly reach: number;
  readonly muzzle: number;
}

export function anchorsOf(model: Pick<UnitModel, 'height' | 'pieces'>): Anchors {
  const height = model.height / 100;
  const turret = model.pieces.find((p) => p.kind === 'turret');
  if (!turret) return { height, pivot: undefined, reach: 0, muzzle: height * 0.7 };
  const bytes = turret.mesh.vertices;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const stride = bytes.byteLength / Math.max(1, turret.mesh.count);
  let reach = 0, z = 0;
  for (let i = 0; i < turret.mesh.count; i++) {
    const x = view.getFloat32(i * stride, true);
    if (x > reach) {
      reach = x;
      z = view.getFloat32(i * stride + 8, true);
    }
  }
  const [px, py, pz] = turret.pivot;
  return { height, pivot: { x: px / 100, y: py / 100, z: pz / 100 }, reach: reach / 100, muzzle: (pz + z) / 100 };
}

/**
 * The barrel's end on the ground plan, tiles, for a unit at (x, y) facing `heading` with its gun `aim` further round; its
 * height is `anchors.muzzle`.
 */
export function muzzleAt(anchors: Anchors, x: number, y: number, heading: number, aim: number, out: { x: number; y: number }): { x: number; y: number } {
  const p = anchors.pivot;
  if (!p) {
    out.x = x;
    out.y = y;
    return out;
  }
  const c = Math.cos(heading), s = Math.sin(heading);
  out.x = x + p.x * c - p.y * s + Math.cos(heading + aim) * anchors.reach;
  out.y = y + p.x * s + p.y * c + Math.sin(heading + aim) * anchors.reach;
  return out;
}

/** A piece thrown off a unit: it flies in an arc, tumbling, lies where it falls and then sinks into the ground. */
export interface Piece {
  model: number;
  team: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  vx: number;
  vy: number;
  vz: number;
  spin: number;
  born: number;
  /** When it goes, ms. */
  until: number;
}

export const MAX_PIECES = 60;
export const PIECE_MS = 4500;
const SINK_MS = 900;
/** Tiles under the ground a sunk piece ends. */
const SINK = 0.25;
const GRAVITY = 9;

export class Debris {
  /** The first `count` are live. */
  readonly pieces: Piece[] = [];
  count = 0;

  constructor(private readonly random: () => number = Math.random) {}

  clear(): void {
    this.count = 0;
  }

  /** Throws a piece from (x, y) at height `z`. When full, the oldest goes. */
  throw(model: number, team: number, x: number, y: number, z: number, now: number): void {
    let slot = this.count;
    if (slot >= MAX_PIECES) {
      slot = 0;
      for (let i = 1; i < this.count; i++) if (this.pieces[i].born < this.pieces[slot].born) slot = i;
    } else this.count++;
    const p = (this.pieces[slot] ??= { model, team, x, y, z, heading: 0, vx: 0, vy: 0, vz: 0, spin: 0, born: now, until: now });
    const way = this.random() * Math.PI * 2, speed = 0.5 + this.random() * 1.3;
    p.model = model;
    p.team = team;
    p.x = x;
    p.y = y;
    p.z = z;
    p.heading = this.random() * Math.PI * 2;
    p.vx = Math.cos(way) * speed;
    p.vy = Math.sin(way) * speed;
    p.vz = 1.6 + this.random() * 1.6;
    p.spin = (this.random() < 0.5 ? -1 : 1) * (4 + this.random() * 6);
    p.born = now;
    p.until = now + PIECE_MS + this.random() * 800;
  }

  /** Moves everything on by `dt` seconds and drops what has gone. */
  update(now: number, dt: number): void {
    let kept = 0;
    for (let i = 0; i < this.count; i++) {
      const p = this.pieces[i];
      if (now >= p.until) continue;
      if (p.vz !== 0 || p.z > 0) {
        p.vz -= GRAVITY * dt;
        p.z += p.vz * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.heading += p.spin * dt;
        if (p.z <= 0) {
          p.z = 0;
          p.vz = 0;
        }
      } else if (p.until - now < SINK_MS) p.z = -SINK * (1 - (p.until - now) / SINK_MS);
      // Swapped, not copied over, so that the pool keeps its objects.
      this.pieces[i] = this.pieces[kept];
      this.pieces[kept++] = p;
    }
    this.count = kept;
  }
}
