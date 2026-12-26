/**
 * Grouping for very far zooms (large maps at 2 to 4 px per tile), where a crowd of icons is a smear: units of one owner in
 * the same square of a grid become one icon with a count. Linear in the number of units, and the result depends only on
 * the order they are given in.
 */
import { mesh, type Flat, type Mesh, type Point } from '../scene';

/** Zoom (px per tile) below which units are grouped. */
export const CLUSTER_BELOW = 6;
/** The side of a grouping square, CSS px. */
export const CLUSTER_PX = 36;

export interface Cluster {
  /** The mean of its units, tiles. */
  x: number;
  y: number;
  team: number;
  count: number;
  /** The index (as passed to `add`) of a unit of the commonest kind: whose icon and heading to show. */
  lead: number;
  /** Majority vote bookkeeping. */
  kind: number;
  votes: number;
  /** Its grid square. */
  key: number;
}

export class Clusters {
  /** The groups, in the order their first unit was added. Only the first `count` are current. */
  readonly list: Cluster[] = [];
  count = 0;
  private cell = 1;
  private readonly at = new Map<number, Cluster>();
  private readonly teams: number[] = [];

  /** Starts again for a zoom. */
  begin(ppt: number): void {
    this.cell = CLUSTER_PX / ppt;
    this.count = 0;
    this.at.clear();
  }

  /** `kind` is any small number that is the same for units that look the same. Maps up to 4096 cells a side. */
  add(index: number, x: number, y: number, team: number, kind: number): void {
    let t = this.teams.indexOf(team);
    if (t < 0) t = this.teams.push(team) - 1;
    const key = (t * 4096 + Math.floor(y / this.cell)) * 4096 + Math.floor(x / this.cell);
    let c = this.at.get(key);
    if (!c) {
      c = this.list[this.count] ??= { x: 0, y: 0, team: 0, count: 0, lead: 0, kind: 0, votes: 0, key: 0 };
      this.count++;
      c.x = x;
      c.y = y;
      c.team = team;
      c.count = 1;
      c.lead = index;
      c.kind = kind;
      c.votes = 1;
      c.key = key;
      this.at.set(key, c);
      return;
    }
    c.count++;
    c.x += (x - c.x) / c.count;
    c.y += (y - c.y) / c.count;
    if (c.kind === kind) c.votes++;
    else if (--c.votes < 0) {
      c.kind = kind;
      c.lead = index;
      c.votes = 1;
    }
  }

  /**
   * Call after the last `add`: joins groups of one owner that a grid line cut apart (centres closer than most of a square),
   * so that their icons do not sit on each other. Each group looks only at the eight squares round its own.
   */
  finish(): void {
    const reach = this.cell * 0.85;
    for (let i = 0; i < this.count; i++) {
      const c = this.list[i];
      if (!c.count) continue;
      for (let n = 0; n < 9; n++) {
        const other = this.at.get(c.key + (Math.floor(n / 3) - 1) * 4096 + (n % 3) - 1);
        if (!other || other === c || !other.count || Math.hypot(other.x - c.x, other.y - c.y) >= reach) continue;
        // The bigger one stays where it is in the list and gives the icon.
        if (other.count > c.count) {
          c.lead = other.lead;
          c.kind = other.kind;
        }
        const total = c.count + other.count;
        c.x += ((other.x - c.x) * other.count) / total;
        c.y += ((other.y - c.y) * other.count) / total;
        c.count = total;
        other.count = 0;
      }
    }
    let kept = 0;
    for (let i = 0; i < this.count; i++) {
      const c = this.list[i];
      if (!c.count) continue;
      this.list[i] = this.list[kept];
      this.list[kept++] = c;
    }
    this.count = kept;
  }
}

/** A 3 x 5 pixel font: rows top to bottom. */
const DIGITS: Record<string, string> = {
  '0': '111101101101111', '1': '010110010010111', '2': '111001111100111', '3': '111001111001111', '4': '101101111001001',
  '5': '111100111001111', '6': '111100111101111', '7': '111001010010010', '8': '111101111101111', '9': '111101111001111', '+': '000010111010000',
};

/** The most a badge counts: beyond it shows "99+". */
export const badgeText = (count: number): string => (count > 99 ? '99+' : String(count));

/** A dark plate with the count, hung below and to the right of an icon. Drawn like `iconMesh`, and added with `castShadow: false`. */
export function badgeMesh(count: number): Mesh {
  const text = badgeText(count);
  const px = 12, left = 4, top = 12;
  return mesh((m) => {
    const quad = (x0: number, y0: number, x1: number, y1: number, z: number, colour: number): void => {
      const outline: Flat[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
      m.face(outline.map(([x, y]): Point => [x, y, z]), [0, 0, -1], { colour, glow: 0.8, rim: false });
    };
    // Above the icon's own layers.
    quad(left, top, left + (text.length * 4 + 1) * px, top + 7 * px, 3, 0x0b0e13);
    for (let i = 0; i < text.length; i++) {
      const bits = DIGITS[text[i]];
      for (let b = 0; b < 15; b++) {
        if (bits[b] !== '1') continue;
        const x = left + (1 + i * 4 + (b % 3)) * px, y = top + (1 + Math.floor(b / 3)) * px;
        quad(x, y, x + px, y + px, 3.5, 0xffffff);
      }
    }
  });
}
