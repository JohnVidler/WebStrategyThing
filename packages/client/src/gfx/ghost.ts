/** The picture of a building as a Pixi texture, for the placement ghosts: drawn once per design, colour and zoom step. */
import { Texture, type Sprite } from 'pixi.js';
import { IdleQueue } from './idle';
import { DENSITY, drawPicture } from './picture';

/** Textures kept: a few designs at a few zooms. */
const KEPT = 24;
/** Zoom steps to a doubling: a ghost is scaled by at most 2^(1/STEPS). */
const STEPS = 2;

interface Entry {
  parts: readonly string[];
  colour: number;
  step: number;
  texture: Texture;
  anchorX: number;
  anchorY: number;
  /** Texture px to a tile. */
  ppt: number;
}

/** The zoom (CSS px to a tile) a ghost is drawn at for a screen showing `scale`: the step at or above it. */
export function ghostStep(scale: number): number {
  return Math.ceil(Math.log2(Math.max(8, Math.min(180, scale))) * STEPS);
}

export class GhostArt {
  /** Most recently used last. */
  private readonly entries: Entry[] = [];
  /** A picture at a new zoom waits for a quiet moment here. */
  private readonly later = new IdleQueue();

  /**
   * Gives `sprite`, placed at the middle of the footprint on the ground, the design's picture at `scale` screen px to a tile.
   * False without WebGL2: the caller uses the old art. Allocates nothing when the picture is already there.
   */
  apply(sprite: Sprite, parts: readonly string[], colour: number, scale: number): boolean {
    const step = ghostStep(scale);
    const { entries } = this;
    let at = entries.length - 1;
    while (at >= 0 && !(entries[at].parts === parts && entries[at].colour === colour && entries[at].step === step)) at--;
    let e = entries[at];
    if (!e) {
      // Another zoom of the same stands in, scaled, while this one is drawn; the first of all is drawn here and now.
      let other = entries.length - 1;
      while (other >= 0 && !(entries[other].parts === parts && entries[other].colour === colour)) other--;
      if (other >= 0) {
        e = entries[other];
        if (!this.later.length) void this.later.add(() => this.make(parts, colour, step));
      } else {
        const made = this.make(parts, colour, step);
        if (!made) return false;
        e = made;
      }
    } else if (at !== entries.length - 1) {
      entries.splice(at, 1);
      entries.push(e);
    }
    sprite.texture = e.texture;
    sprite.anchor.set(e.anchorX, e.anchorY);
    sprite.scale.set(scale / e.ppt);
    return true;
  }

  private make(parts: readonly string[], colour: number, step: number): Entry | undefined {
    const made = drawPicture(parts, colour, () => 2 ** (step / STEPS), Math.min(DENSITY, globalThis.devicePixelRatio || 1));
    if (!made) return undefined;
    const e = { parts, colour, step, texture: Texture.from(made.canvas, true), anchorX: made.anchorX / made.width, anchorY: made.anchorY / made.height, ppt: made.ppt };
    this.entries.push(e);
    // A sprite still holding a dropped one is hidden, and gets another before it shows again.
    if (this.entries.length > KEPT) this.entries.shift()!.texture.destroy(true);
    return e;
  }
}
