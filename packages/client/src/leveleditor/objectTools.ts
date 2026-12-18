import type { FeatureName, LevelDoc, LevelPoint } from '@wst/engine';
import { classKnown, featureSize, footOf, Occupancy, type Foot } from './footprint';
import { addFeature, addField, addMarker, addPath, addPlaced, addRegion, boxOfItems, copyItems, deleteItems, duplicateItems, itemAt, itemsInBox, moveItems, pasteClip, sameItem, type Clip, type Item } from './objects';
import { movePathPoint, pathPointAt, regionHandleAt, resizeRegion, type RegionHandle } from './handles';
import type { Placing } from './palette';

/**
 * The mouse model for placing and selecting things, as a state machine with no DOM: the editor feeds it tiles and keys, and
 * commits the documents it returns (one undo step each). Mouse moves ask `ghostOk` and allocate nothing: the fit questions are
 * answered by an `Occupancy` built once per document (or per drag), and a drag's items are copied into typed arrays at its start.
 */

export type Mode = 'terrain' | 'select' | 'place' | 'region' | 'marker' | 'path';

export interface Mods {
  readonly alt: boolean;
  readonly shift: boolean;
  readonly ctrl: boolean;
}
export interface Layers {
  objects: boolean;
  regions: boolean;
  markers: boolean;
  paths: boolean;
}

export type Drag = { t: 'box'; ax: number; ay: number } | { t: 'move'; ax: number; ay: number; dup: boolean; items: Item[] } | { t: 'region'; ax: number; ay: number } | { t: 'resize'; i: number; h: RegionHandle } | { t: 'point'; i: number; k: number };

const KIND_UNIT = 1;
const KIND_BUILDING = 2;
const KIND_FIELD = 3;
const KIND_FEATURE = 4;

/** Whether a selection could stand at an offset: answers with no allocation once `begin` has run. */
export class MoveGhost {
  private occ: Occupancy | null = null;
  private count = 0;
  private kinds = new Uint8Array(0);
  private xs = new Int16Array(0);
  private ys = new Int16Array(0);
  private feet: (Foot | null)[] = [];
  private names: (FeatureName | null)[] = [];
  private x0 = 0;
  private y0 = 0;
  private x1 = 0;
  private y1 = 0;
  private w = 0;
  private h = 0;

  /** Prepares for moving `items` of `doc`. When `copies` the originals stay put and so still block. */
  begin(doc: LevelDoc, items: readonly Item[], copies: boolean): void {
    const skipO = new Set<number>();
    const skipF = new Set<number>();
    for (const it of items) (it.kind === 'object' ? skipO : it.kind === 'feature' ? skipF : new Set<number>()).add(it.i);
    this.occ = Occupancy.of(doc, copies ? undefined : { objects: skipO, features: skipF });
    this.w = doc.terrain.width;
    this.h = doc.terrain.height;
    const box = boxOfItems(doc, items);
    this.x0 = box?.x ?? 0;
    this.y0 = box?.y ?? 0;
    this.x1 = box ? box.x + box.w : 0;
    this.y1 = box ? box.y + box.h : 0;
    const n = items.length;
    this.kinds = new Uint8Array(n);
    this.xs = new Int16Array(n);
    this.ys = new Int16Array(n);
    this.feet = new Array<Foot | null>(n).fill(null);
    this.names = new Array<FeatureName | null>(n).fill(null);
    this.count = 0;
    for (const it of items) {
      if (it.kind === 'object') {
        const o = doc.objects[it.i];
        if (!o) continue;
        const k = this.count++;
        this.xs[k] = o.x;
        this.ys[k] = o.y;
        if (o.type === 'field') this.kinds[k] = KIND_FIELD;
        else {
          const foot = footOf(doc, o.owner, o.class) ?? null;
          this.feet[k] = foot;
          this.kinds[k] = foot?.structure ? KIND_BUILDING : KIND_UNIT;
        }
      } else if (it.kind === 'feature') {
        const f = doc.features[it.i];
        if (!f) continue;
        const k = this.count++;
        this.xs[k] = f.x;
        this.ys[k] = f.y;
        this.kinds[k] = KIND_FEATURE;
        this.names[k] = f.kind;
      }
    }
  }

  fits(dx: number, dy: number): boolean {
    const occ = this.occ;
    if (!occ) return false;
    if (this.x0 + dx < 0 || this.y0 + dy < 0 || this.x1 + dx > this.w || this.y1 + dy > this.h) return false;
    for (let k = 0; k < this.count; k++) {
      const x = this.xs[k] + dx;
      const y = this.ys[k] + dy;
      switch (this.kinds[k]) {
        case KIND_FIELD:
          if (!occ.fieldFits(x, y)) return false;
          break;
        case KIND_FEATURE:
          if (!occ.featureFits(this.names[k]!, x, y)) return false;
          break;
        case KIND_BUILDING:
          if (!occ.buildingFits(this.feet[k]!, x, y)) return false;
          break;
        default: {
          const foot = this.feet[k];
          if (foot && !occ.unitFits(foot, x, y)) return false;
        }
      }
    }
    return true;
  }
}

export class ObjectTools {
  mode: Mode = 'select';
  placing: Placing | null = null;
  /** The faction slot new units and buildings go to. */
  owner = 1;
  selection: Item[] = [];
  drag: Drag | null = null;
  /** The tile under the pointer (-1 before any move). */
  hx = -1;
  hy = -1;
  /** The offset of a move drag, and whether it would fit. */
  dx = 0;
  dy = 0;
  ghostOk = true;
  /** A path being laid down, point by point. */
  pathPoints: LevelPoint[] = [];
  readonly layers: Layers = { objects: true, regions: true, markers: true, paths: true };
  clip: Clip | undefined;

  private doc: LevelDoc | null = null;
  private occ: Occupancy | null = null;
  private foot: Foot | null = null;
  private readonly mover = new MoveGhost();

  /** Tells the tools which document is current (after every commit, undo, redo or load). Drops a selection that no longer exists. */
  setDoc(doc: LevelDoc): void {
    if (doc === this.doc) return;
    this.doc = doc;
    this.occ = null;
    this.foot = this.placing?.type === 'unit' ? (footOf(doc, this.owner, this.placing.name) ?? null) : null;
    this.selection = this.selection.filter((it) => (it.kind === 'object' ? it.i < doc.objects.length : it.kind === 'feature' ? it.i < doc.features.length : it.kind === 'region' ? it.i < doc.regions.length : it.kind === 'marker' ? it.i < doc.markers.length : it.i < doc.paths.length));
    this.recompute();
  }

  /** Forgets selection and any drag (a new document, a tab change). */
  reset(): void {
    this.selection = [];
    this.drag = null;
    this.pathPoints = [];
    this.doc = null;
    this.occ = null;
  }

  setMode(mode: Mode, placing: Placing | null = null): void {
    this.mode = mode;
    this.placing = mode === 'place' ? placing : null;
    this.drag = null;
    this.pathPoints = [];
    this.occ = null;
    if (this.doc) this.foot = this.placing?.type === 'unit' ? (footOf(this.doc, this.owner, this.placing.name) ?? null) : null;
    this.recompute();
  }

  setOwner(slot: number): void {
    this.owner = slot;
    if (this.doc && this.placing?.type === 'unit') this.foot = footOf(this.doc, slot, this.placing.name) ?? null;
    this.recompute();
  }

  /** Can the thing being placed stand at (x, y)? */
  placeFits(x: number, y: number): boolean {
    const doc = this.doc;
    const p = this.placing;
    if (!doc || !p) return false;
    const occ = (this.occ ??= Occupancy.of(doc));
    if (p.type === 'field') return occ.fieldFits(x, y);
    if (p.type === 'feature') return occ.featureFits(p.name as FeatureName, x, y);
    const foot = this.foot;
    if (!foot || !doc.factions.some((f) => f.slot === this.owner) || !classKnown(doc, this.owner, p.name)) return false;
    return foot.structure ? occ.buildingFits(foot, x, y) : occ.unitFits(foot, x, y);
  }

  /** Side of the box the placement ghost covers (1 for a unit or field). */
  get ghostSize(): number {
    const p = this.placing;
    if (!p) return 1;
    if (p.type === 'feature') return featureSize(p.name as FeatureName);
    return this.foot?.structure ? this.foot.size : 1;
  }

  /** Re-asks whether the current ghost fits (after the pointer or the drag moved). */
  recompute(): void {
    if (this.drag?.t === 'move') this.ghostOk = this.mover.fits(this.dx, this.dy);
    else if (this.mode === 'place') this.ghostOk = this.placeFits(this.hx, this.hy);
    else this.ghostOk = true;
  }

  /** The pointer is over tile (x, y). */
  move(x: number, y: number): void {
    this.hx = x;
    this.hy = y;
    const d = this.drag;
    if (d?.t === 'move') {
      this.dx = x - d.ax;
      this.dy = y - d.ay;
    }
    this.recompute();
  }

  private layerFlags(): { objects: boolean; markup: boolean } {
    return { objects: this.layers.objects, markup: this.layers.regions || this.layers.markers || this.layers.paths };
  }

  private shown(it: Item): boolean {
    return it.kind === 'region' ? this.layers.regions : it.kind === 'marker' ? this.layers.markers : it.kind === 'path' ? this.layers.paths : this.layers.objects;
  }

  private visibleItem(doc: LevelDoc, x: number, y: number): Item | undefined {
    const it = itemAt(doc, x, y, this.layerFlags());
    return it && this.shown(it) ? it : undefined;
  }

  /** Pointer down on tile (x, y). Returns a new document when the press itself placed something. */
  down(doc: LevelDoc, x: number, y: number, mods: Mods): LevelDoc {
    this.setDoc(doc);
    this.hx = x;
    this.hy = y;
    if (this.mode === 'select') {
      const only = this.selection.length === 1 && !mods.shift && !mods.alt ? this.selection[0] : undefined;
      if (only?.kind === 'region' && this.layers.regions) {
        const h = regionHandleAt(doc, only.i, x, y);
        if (h) {
          this.drag = { t: 'resize', i: only.i, h };
          return doc;
        }
      } else if (only?.kind === 'path' && this.layers.paths) {
        const k = pathPointAt(doc, only.i, x, y);
        if (k >= 0) {
          this.drag = { t: 'point', i: only.i, k };
          return doc;
        }
      }
      const hit = this.visibleItem(doc, x, y);
      if (hit && mods.shift) {
        const at = this.selection.findIndex((s) => sameItem(s, hit));
        if (at >= 0) this.selection.splice(at, 1);
        else this.selection.push(hit);
        return doc;
      }
      if (hit) {
        if (!this.selection.some((s) => sameItem(s, hit))) this.selection = [hit];
        this.drag = { t: 'move', ax: x, ay: y, dup: mods.alt, items: this.selection.slice() };
        this.dx = 0;
        this.dy = 0;
        this.mover.begin(doc, this.selection, mods.alt);
        this.ghostOk = true;
      } else {
        if (!mods.shift) this.selection = [];
        this.drag = { t: 'box', ax: x, ay: y };
      }
      return doc;
    }
    if (this.mode === 'place' && this.placing) {
      if (!this.placeFits(x, y)) return doc;
      const p = this.placing;
      const next = p.type === 'field' ? addField(doc, x, y) : p.type === 'feature' ? addFeature(doc, p.name as FeatureName, x, y) : addPlaced(doc, this.owner, p.name, x, y);
      if (next !== doc) this.selection = [];
      return next;
    }
    if (this.mode === 'region') {
      this.drag = { t: 'region', ax: x, ay: y };
      return doc;
    }
    if (this.mode === 'marker') {
      const next = addMarker(doc, x, y);
      if (next !== doc) this.selection = [{ kind: 'marker', i: next.markers.length - 1 }];
      return next;
    }
    if (this.mode === 'path') {
      const last = this.pathPoints[this.pathPoints.length - 1];
      if (x >= 0 && y >= 0 && x < doc.terrain.width && y < doc.terrain.height && !(last && last.x === x && last.y === y)) this.pathPoints.push({ x, y });
    }
    return doc;
  }

  /** Pointer up. Returns the document after the drag finished (the same one when nothing changed). */
  up(doc: LevelDoc, x: number, y: number, mods: Mods): LevelDoc {
    this.setDoc(doc);
    const d = this.drag;
    this.drag = null;
    this.dx = 0;
    this.dy = 0;
    if (!d) return doc;
    if (d.t === 'box') {
      const found = itemsInBox(doc, d.ax, d.ay, x, y, this.layerFlags()).filter((it) => this.shown(it));
      if (mods.shift) for (const it of found) if (!this.selection.some((s) => sameItem(s, it))) this.selection.push(it);
      if (!mods.shift) this.selection = found;
      return doc;
    }
    if (d.t === 'resize') return resizeRegion(doc, d.i, d.h, x, y);
    if (d.t === 'point') return movePathPoint(doc, d.i, d.k, x, y);
    if (d.t === 'region') {
      const next = addRegion(doc, d.ax, d.ay, x, y);
      if (next !== doc) this.selection = [{ kind: 'region', i: next.regions.length - 1 }];
      return next;
    }
    const dx = x - d.ax;
    const dy = y - d.ay;
    if ((dx === 0 && dy === 0) || !this.mover.fits(dx, dy)) return doc;
    if (d.dup) {
      const out = duplicateItems(doc, d.items, dx, dy);
      if (out.doc !== doc) this.selection = out.items;
      return out.doc;
    }
    return moveItems(doc, d.items, dx, dy);
  }

  /** What the current handle drag would make of the document, for the overlay (the same document when it is not a handle drag or changes nothing). */
  handlePreview(doc: LevelDoc): LevelDoc {
    const d = this.drag;
    if (d?.t === 'resize') return resizeRegion(doc, d.i, d.h, this.hx, this.hy);
    if (d?.t === 'point') return movePathPoint(doc, d.i, d.k, this.hx, this.hy);
    return doc;
  }

  /**
   * Arrow keys: the selection moves by (dx, dy) tiles under the same fit rules as a drag. Returns the new document, or the
   * same one when nothing is selected or the move would not fit (so a blocked key does nothing).
   */
  nudge(doc: LevelDoc, dx: number, dy: number): LevelDoc {
    this.setDoc(doc);
    if (!this.selection.length || (dx === 0 && dy === 0)) return doc;
    this.mover.begin(doc, this.selection, false);
    return this.mover.fits(dx, dy) ? moveItems(doc, this.selection, dx, dy) : doc;
  }

  /** Enter or a double-click: lays the path down. */
  finishPath(doc: LevelDoc): LevelDoc {
    const pts = this.pathPoints;
    this.pathPoints = [];
    if (!pts.length) return doc;
    const next = addPath(doc, pts);
    if (next !== doc) this.selection = [{ kind: 'path', i: next.paths.length - 1 }];
    return next;
  }

  /** Delete: removes the selection. */
  deleteSelection(doc: LevelDoc): LevelDoc {
    const next = deleteItems(doc, this.selection);
    if (next !== doc) this.selection = [];
    return next;
  }

  copy(doc: LevelDoc): boolean {
    this.clip = copyItems(doc, this.selection) ?? this.clip;
    return this.selection.length > 0;
  }

  /** Pastes the clip with its top-left at the pointer. */
  paste(doc: LevelDoc): LevelDoc {
    if (!this.clip) return doc;
    const out = pasteClip(doc, this.clip, Math.max(0, this.hx), Math.max(0, this.hy));
    if (out.doc !== doc) this.selection = out.items;
    return out.doc;
  }

  /** Esc: cancels what is in progress, else clears the selection, else goes back to Select. Returns true when something changed. */
  escape(): boolean {
    if (this.drag) {
      this.drag = null;
      this.dx = 0;
      this.dy = 0;
      this.recompute();
      return true;
    }
    if (this.pathPoints.length) {
      this.pathPoints = [];
      return true;
    }
    if (this.selection.length) {
      this.selection = [];
      return true;
    }
    if (this.mode !== 'select' && this.mode !== 'terrain') {
      this.setMode('select');
      return true;
    }
    return false;
  }
}
