import type { LevelDoc } from '@wst/engine';
import { gridOf, rowsOf, withRows } from './doc';
import { brushRadius, fillFrom, paintDisc, paintLine, paintRect, type MirrorMode } from './terrainTools';

/**
 * One drag of a terrain tool, as plain logic. `begin` copies the document's ground into a grid; `down`, `move` and `up` paint it
 * and report the cells they changed as flat [index, elevation, ...] pairs (what the view patches in place); `finish` gives the
 * new document, or the same one if nothing changed (so a click that changes nothing is not an undo step).
 */

export type TerrainToolId = 'brush' | 'eraser' | 'fill' | 'rect';

export interface TerrainBrush {
  readonly tool: TerrainToolId;
  /** Elevation painted (the eraser always paints ground, 0). */
  readonly elevation: number;
  readonly size: number;
  readonly mirror: MirrorMode;
  /** Rings of fall-off at the rim of the brush (0 or missing: a hard edge). Ground and the eraser are never feathered. */
  readonly feather?: number;
}

export class TerrainStroke {
  private readonly grid: Int8Array;
  private readonly w: number;
  private readonly h: number;
  private readonly r: number;
  private readonly e: number;
  private readonly feather: number;
  private lastX = 0;
  private lastY = 0;
  private startX = 0;
  private startY = 0;
  private changed = false;

  constructor(
    private readonly doc: LevelDoc,
    private readonly brush: TerrainBrush,
  ) {
    this.grid = gridOf(doc);
    this.w = doc.terrain.width;
    this.h = doc.terrain.height;
    this.r = brushRadius(brush.size);
    this.e = brush.tool === 'eraser' ? 0 : brush.elevation;
    this.feather = brush.tool === 'brush' ? Math.max(0, Math.floor(brush.feather ?? 0)) : 0;
  }

  /** The corner of a rectangle being dragged (null for other tools), for the ghost. */
  get anchor(): { x: number; y: number } | null {
    return this.brush.tool === 'rect' ? { x: this.startX, y: this.startY } : null;
  }

  down(x: number, y: number, out: number[]): void {
    this.startX = this.lastX = x;
    this.startY = this.lastY = y;
    const n = out.length;
    if (this.brush.tool === 'fill') fillFrom(this.grid, this.w, this.h, x, y, this.e, this.brush.mirror, out);
    else if (this.brush.tool !== 'rect') paintDisc(this.grid, this.w, this.h, x, y, this.r, this.e, this.brush.mirror, out, this.feather);
    if (out.length > n) this.changed = true;
  }

  move(x: number, y: number, out: number[]): void {
    if (x === this.lastX && y === this.lastY) return;
    const n = out.length;
    if (this.brush.tool === 'brush' || this.brush.tool === 'eraser') paintLine(this.grid, this.w, this.h, this.lastX, this.lastY, x, y, this.r, this.e, this.brush.mirror, out, this.feather);
    this.lastX = x;
    this.lastY = y;
    if (out.length > n) this.changed = true;
  }

  /** The pointer came up at (x, y): a rectangle is filled now. */
  up(x: number, y: number, out: number[]): void {
    const n = out.length;
    if (this.brush.tool === 'rect') paintRect(this.grid, this.w, this.h, this.startX, this.startY, x, y, this.e, this.brush.mirror, out);
    else this.move(x, y, out);
    if (out.length > n) this.changed = true;
  }

  finish(): LevelDoc {
    return this.changed ? withRows(this.doc, rowsOf(this.grid, this.w, this.h)) : this.doc;
  }
}
