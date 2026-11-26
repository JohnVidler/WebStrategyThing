import { LEVEL_CAPS, type FeatureName, type LevelDoc, type LevelPoint } from '@wst/engine';
import { featureSize, footOf, Occupancy, type Foot } from './footprint';
import {
  addFeature,
  addField,
  addMarker,
  addPath,
  addPlaced,
  addRegion,
  copyItems,
  deleteItems,
  duplicateItems,
  itemAt,
  itemBox,
  itemsInBox,
  moveItems,
  pasteClip,
  sameItem,
  type Clip,
  type Item,
} from './objects';
import type { PlaceWhat } from './palette';

/**
 * The mouse model for placed things, without any DOM: what a click, a drag and a key do in each mode, and the ghost the overlay
 * draws. The editor feeds it tile positions and keys and gives it a host to commit through (one `commit` per gesture, so one undo
 * step). Moving the pointer allocates nothing: the ghost is a reused buffer, and the footprint questions are `Occupancy` index loops.
 */

export type ToolMode =
  | { readonly kind: 'select' }
  | { readonly kind: 'place'; readonly what: PlaceWhat }
  /** The next click on the map is handed to `apply` (a faction's start or home tile), then the tool goes back to select. */
  | { readonly kind: 'pick'; readonly label: string; readonly apply: (x: number, y: number) => void };

export const SELECT_MODE: ToolMode = { kind: 'select' };

export interface Layers {
  readonly objects: boolean;
  readonly markup: boolean;
}

export interface ToolHost {
  doc(): LevelDoc;
  /** Makes `next` the document (one undo step) and `selection` the selection. */
  commit(next: LevelDoc, selection: Item[]): void;
  notice(text: string): void;
  /** The faction slot new units and buildings belong to. */
  owner(): number;
  layers(): Layers;
  /** The matter in a newly placed resource field. */
  amount(): number;
}

export interface Mods {
  readonly alt: boolean;
  readonly shift: boolean;
}

/** Ghost rectangles kept at most (a row longer than this is still placed, only the first ones are drawn). */
export const GHOST_MAX = 256;
const ROW_MAX = 128;

const NONE = 0;
const ROW = 1;
const RECT = 2;
const MOVE = 3;
const BOX = 4;

// What a moved or placed rectangle is, for the footprint question.
const K_UNIT = 0;
const K_BUILDING = 1;
const K_FIELD = 2;
const K_FEATURE = 3;
const K_MARKUP = 4;

export class MapTool {
  mode: ToolMode = SELECT_MODE;
  selection: Item[] = [];
  /** Points of a path being drawn (not yet in the document). */
  readonly pathPoints: LevelPoint[] = [];
  /** Where the pointer is (a tile, maybe off the map), once it has moved over the map. */
  hoverX = NaN;
  hoverY = NaN;
  hasHover = false;

  /** The ghost: x, y, w, h, ok (1 or 0) per rectangle, `ghostCount` of them. */
  readonly ghost = new Float64Array(GHOST_MAX * 5);
  ghostCount = 0;
  /** True when the box-select or region rectangle (`dragRect`) is being dragged out. */
  dragRectOn = false;
  readonly dragRect = { x: 0, y: 0, w: 0, h: 0 };

  private drag = NONE;
  private sx = 0;
  private sy = 0;
  private cx = 0;
  private cy = 0;
  private copying = false;
  private adding = false;
  private moveHit: Item | null = null;
  private clip: Clip | null = null;

  private occDoc: LevelDoc | null = null;
  private occ: Occupancy | null = null;

  // The moving selection, captured at the start of a drag so the pointer moves do no lookups.
  private mvCount = 0;
  private mvKind = new Int8Array(0);
  private mvX = new Int32Array(0);
  private mvY = new Int32Array(0);
  private mvW = new Int32Array(0);
  private mvH = new Int32Array(0);
  private mvFoot: (Foot | undefined)[] = [];
  private mvFeature: (FeatureName | undefined)[] = [];
  private mvOcc: Occupancy | null = null;

  constructor(private readonly host: ToolHost) {}

  // --- modes ---------------------------------------------------------------------------------

  setMode(mode: ToolMode): void {
    this.cancel();
    this.pathPoints.length = 0;
    this.mode = mode;
    this.refreshGhost();
  }

  setSelection(items: Item[]): void {
    this.selection = items;
  }

  /** True when a gesture or a half-drawn path is under way. */
  get busy(): boolean {
    return this.drag !== NONE || this.pathPoints.length > 0;
  }

  /** Abandons the gesture under way (a drag, a path being drawn). True if there was one. */
  cancel(): boolean {
    const was = this.busy;
    this.drag = NONE;
    this.dragRectOn = false;
    this.pathPoints.length = 0;
    this.mvOcc = null;
    this.refreshGhost();
    return was;
  }

  /** Escape: abandon the gesture, else drop the tool, else clear the selection. True if anything changed. */
  escape(): boolean {
    if (this.cancel()) return true;
    if (this.mode.kind !== 'select') {
      this.setMode(SELECT_MODE);
      return true;
    }
    if (this.selection.length) {
      this.selection = [];
      return true;
    }
    return false;
  }

  /** Right click: finish a path being drawn, else drop the tool (or clear the selection). */
  rightClick(): void {
    if (this.drag !== NONE) return void this.cancel();
    if (this.pathPoints.length > 0) return this.finishPath();
    this.escape();
  }

  // --- what is being placed ------------------------------------------------------------------

  private occupancy(): Occupancy {
    const doc = this.host.doc();
    if (this.occDoc !== doc || !this.occ) {
      this.occ = Occupancy.of(doc);
      this.occDoc = doc;
    }
    return this.occ;
  }

  /** The footprint of what the palette item would place for the current owner, or undefined (unknown class). */
  private placeFoot(what: PlaceWhat): Foot | undefined {
    return what.kind === 'class' ? footOf(this.host.doc(), this.host.owner(), what.name) : undefined;
  }

  private placeSize(what: PlaceWhat, foot: Foot | undefined): number {
    if (what.kind === 'feature') return featureSize(what.name);
    return foot?.structure ? foot.size : 1;
  }

  private fits(what: PlaceWhat, foot: Foot | undefined, occ: Occupancy, x: number, y: number): boolean {
    switch (what.kind) {
      case 'field':
        return occ.fieldFits(x, y);
      case 'feature':
        return occ.featureFits(what.name, x, y);
      case 'class':
        return !!foot && (foot.structure ? occ.buildingFits(foot, x, y) : occ.unitFits(foot, x, y));
      default:
        return occ.inMap(x, y);
    }
  }

  // --- the ghost -----------------------------------------------------------------------------

  private push(x: number, y: number, w: number, h: number, ok: boolean): void {
    if (this.ghostCount >= GHOST_MAX) return;
    const g = this.ghost;
    const i = this.ghostCount++ * 5;
    g[i] = x;
    g[i + 1] = y;
    g[i + 2] = w;
    g[i + 3] = h;
    g[i + 4] = ok ? 1 : 0;
  }

  /** Recomputes `ghost` and the drag rectangle for the pointer and gesture as they are now. Allocation-free except when a move starts. */
  refreshGhost(): void {
    this.ghostCount = 0;
    this.dragRectOn = false;
    const mode = this.mode;
    if (this.drag === MOVE) return this.moveGhost();
    if (this.drag === BOX) {
      this.setRect(this.sx, this.sy, this.cx, this.cy);
      return;
    }
    if (mode.kind !== 'place' || !this.hasHover) return;
    const what = mode.what;
    if (what.kind === 'region') {
      if (this.drag === RECT) this.setRect(this.sx, this.sy, this.cx, this.cy);
      else this.push(this.hoverX, this.hoverY, 1, 1, this.occupancy().inMap(this.hoverX, this.hoverY));
      return;
    }
    if (what.kind === 'marker') return void this.push(this.hoverX, this.hoverY, 1, 1, this.occupancy().inMap(this.hoverX, this.hoverY));
    if (what.kind === 'path') return void this.push(this.hoverX, this.hoverY, 1, 1, this.occupancy().inMap(this.hoverX, this.hoverY));
    const foot = this.placeFoot(what);
    const size = this.placeSize(what, foot);
    const back = (size - 1) >> 1; // the pointer sits near the middle of a building
    const occ = this.occupancy();
    if (this.drag === ROW) {
      const horizontal = Math.abs(this.cx - this.sx) >= Math.abs(this.cy - this.sy);
      const len = Math.max(Math.abs(this.cx - this.sx), Math.abs(this.cy - this.sy));
      const n = Math.min(ROW_MAX, Math.floor(len / size) + 1);
      const dirX = horizontal ? Math.sign(this.cx - this.sx) || 1 : 0;
      const dirY = horizontal ? 0 : Math.sign(this.cy - this.sy) || 1;
      for (let i = 0; i < n; i++) {
        const x = this.sx - back + dirX * i * size;
        const y = this.sy - back + dirY * i * size;
        this.push(x, y, size, size, this.fits(what, foot, occ, x, y));
      }
      return;
    }
    const x = this.hoverX - back;
    const y = this.hoverY - back;
    this.push(x, y, size, size, this.fits(what, foot, occ, x, y));
  }

  private setRect(ax: number, ay: number, bx: number, by: number): void {
    const r = this.dragRect;
    r.x = Math.min(ax, bx);
    r.y = Math.min(ay, by);
    r.w = Math.abs(ax - bx) + 1;
    r.h = Math.abs(ay - by) + 1;
    this.dragRectOn = true;
  }

  private moveGhost(): void {
    const dx = this.cx - this.sx;
    const dy = this.cy - this.sy;
    const occ = this.mvOcc;
    const doc = this.host.doc();
    for (let i = 0; i < this.mvCount; i++) {
      const x = this.mvX[i] + dx;
      const y = this.mvY[i] + dy;
      const w = this.mvW[i];
      const h = this.mvH[i];
      const inside = x >= 0 && y >= 0 && x + w <= doc.terrain.width && y + h <= doc.terrain.height;
      let ok = inside;
      if (ok && occ) {
        const k = this.mvKind[i];
        if (k === K_FIELD) ok = occ.fieldFits(x, y);
        else if (k === K_FEATURE) ok = occ.featureFits(this.mvFeature[i]!, x, y);
        else if (k === K_BUILDING) ok = occ.buildingFits(this.mvFoot[i]!, x, y);
        else if (k === K_UNIT) ok = occ.unitFits(this.mvFoot[i]!, x, y);
      }
      this.push(x, y, w, h, ok);
    }
  }

  /** Does every moving rectangle fit where the drag has put it? */
  private moveFits(): boolean {
    const dx = this.cx - this.sx;
    const dy = this.cy - this.sy;
    const occ = this.mvOcc;
    const doc = this.host.doc();
    for (let i = 0; i < this.mvCount; i++) {
      const x = this.mvX[i] + dx;
      const y = this.mvY[i] + dy;
      if (x < 0 || y < 0 || x + this.mvW[i] > doc.terrain.width || y + this.mvH[i] > doc.terrain.height) return false;
      if (!occ) continue;
      const k = this.mvKind[i];
      if (k === K_FIELD ? !occ.fieldFits(x, y) : k === K_FEATURE ? !occ.featureFits(this.mvFeature[i]!, x, y) : k === K_BUILDING ? !occ.buildingFits(this.mvFoot[i]!, x, y) : k === K_UNIT ? !occ.unitFits(this.mvFoot[i]!, x, y) : false) return false;
    }
    return true;
  }

  private beginMove(copy: boolean): void {
    const doc = this.host.doc();
    const items = this.selection;
    const n = items.length;
    this.mvCount = n;
    this.mvKind = new Int8Array(n);
    this.mvX = new Int32Array(n);
    this.mvY = new Int32Array(n);
    this.mvW = new Int32Array(n);
    this.mvH = new Int32Array(n);
    this.mvFoot = new Array<Foot | undefined>(n);
    this.mvFeature = new Array<FeatureName | undefined>(n);
    const skipObjects = new Set<number>();
    const skipFeatures = new Set<number>();
    for (let i = 0; i < n; i++) {
      const it = items[i];
      const b = itemBox(doc, it);
      if (!b) continue;
      this.mvX[i] = b.x;
      this.mvY[i] = b.y;
      this.mvW[i] = b.w;
      this.mvH[i] = b.h;
      if (it.kind === 'object') {
        const o = doc.objects[it.i];
        if (o.type === 'field') this.mvKind[i] = K_FIELD;
        else {
          const foot = footOf(doc, o.owner, o.class);
          this.mvFoot[i] = foot;
          this.mvKind[i] = foot?.structure ? K_BUILDING : K_UNIT;
          if (!foot) this.mvKind[i] = K_MARKUP; // an unknown class: bounds only
        }
        skipObjects.add(it.i);
      } else if (it.kind === 'feature') {
        this.mvKind[i] = K_FEATURE;
        this.mvFeature[i] = doc.features[it.i].kind;
        skipFeatures.add(it.i);
      } else this.mvKind[i] = K_MARKUP;
    }
    this.mvOcc = copy ? Occupancy.of(doc) : Occupancy.of(doc, { objects: skipObjects, features: skipFeatures });
  }

  // --- the pointer ---------------------------------------------------------------------------

  /** The pointer moved over (or, with a button down, dragged across) tile (x, y). */
  move(x: number, y: number): void {
    this.hasHover = true;
    this.hoverX = x;
    this.hoverY = y;
    if (this.drag !== NONE) {
      this.cx = x;
      this.cy = y;
    }
    this.refreshGhost();
  }

  leave(): void {
    this.hasHover = false;
    this.refreshGhost();
  }

  down(x: number, y: number, mods: Mods): void {
    const doc = this.host.doc();
    const mode = this.mode;
    this.hasHover = true;
    this.hoverX = x;
    this.hoverY = y;
    this.sx = this.cx = x;
    this.sy = this.cy = y;
    if (mode.kind === 'pick') {
      if (this.occupancy().inMap(x, y)) {
        mode.apply(x, y);
        this.setMode(SELECT_MODE);
      }
      return;
    }
    if (mode.kind === 'place') {
      const what = mode.what;
      if (what.kind === 'path') {
        if (!this.occupancy().inMap(x, y)) return;
        const last = this.pathPoints[this.pathPoints.length - 1];
        if (last && last.x === x && last.y === y) return;
        if (this.pathPoints.length >= LEVEL_CAPS.pathPoints) return void this.host.notice(`A path has at most ${LEVEL_CAPS.pathPoints} points.`);
        this.pathPoints.push({ x, y });
        this.refreshGhost();
        return;
      }
      if (what.kind === 'marker') {
        if (!this.occupancy().inMap(x, y)) return;
        const next = addMarker(doc, x, y);
        if (next === doc) return void this.host.notice(`A level has at most ${LEVEL_CAPS.markers} markers.`);
        return this.host.commit(next, [{ kind: 'marker', i: next.markers.length - 1 }]);
      }
      this.drag = what.kind === 'region' ? RECT : ROW;
      this.refreshGhost();
      return;
    }
    // select
    const layers = this.host.layers();
    const hit = itemAt(doc, x, y, layers);
    if (hit) {
      const inSelection = this.selection.some((s) => sameItem(s, hit));
      if (inSelection && mods.shift) {
        this.selection = this.selection.filter((s) => !sameItem(s, hit));
        return;
      }
      if (!inSelection) this.selection = mods.shift ? [...this.selection, hit] : [hit];
      this.moveHit = hit;
      this.copying = mods.alt;
      this.adding = mods.shift;
      this.drag = MOVE;
      this.beginMove(mods.alt);
      this.refreshGhost();
      return;
    }
    this.adding = mods.shift;
    if (!mods.shift) this.selection = [];
    this.drag = BOX;
    this.refreshGhost();
  }

  up(x: number, y: number): void {
    const was = this.drag;
    if (was === NONE) return;
    this.cx = x;
    this.cy = y;
    const doc = this.host.doc();
    this.drag = NONE;
    this.dragRectOn = false;
    if (was === RECT) {
      const next = addRegion(doc, this.sx, this.sy, x, y);
      this.mvOcc = null;
      this.refreshGhost();
      if (next === doc) return void this.host.notice(`A level has at most ${LEVEL_CAPS.regions} regions.`);
      return this.host.commit(next, [{ kind: 'region', i: next.regions.length - 1 }]);
    }
    if (was === ROW) return this.finishRow(x, y);
    if (was === BOX) {
      const found = itemsInBox(doc, this.sx, this.sy, x, y, this.host.layers());
      this.selection = this.adding ? [...this.selection, ...found.filter((f) => !this.selection.some((s) => sameItem(s, f)))] : found;
      this.refreshGhost();
      return;
    }
    // MOVE
    const dx = x - this.sx;
    const dy = y - this.sy;
    const fits = dx === 0 && dy === 0 ? true : this.moveFits();
    this.mvOcc = null;
    this.ghostCount = 0;
    if (dx === 0 && dy === 0) {
      if (!this.adding && this.moveHit && this.selection.length > 1) this.selection = [this.moveHit]; // a click on one of several keeps just it
      return;
    }
    if (!fits) return void this.host.notice('That does not fit there: the selection stays where it was.');
    if (this.copying) {
      const copy = duplicateItems(doc, this.selection, dx, dy);
      if (copy.doc !== doc) this.host.commit(copy.doc, copy.items);
      return;
    }
    const next = moveItems(doc, this.selection, dx, dy);
    if (next !== doc) this.host.commit(next, this.selection);
  }

  private finishRow(x: number, y: number): void {
    const mode = this.mode;
    if (mode.kind !== 'place') return;
    const doc = this.host.doc();
    const what = mode.what;
    const foot = this.placeFoot(what);
    const size = this.placeSize(what, foot);
    const back = (size - 1) >> 1;
    const occ = Occupancy.of(doc);
    const horizontal = Math.abs(x - this.sx) >= Math.abs(y - this.sy);
    const len = Math.max(Math.abs(x - this.sx), Math.abs(y - this.sy));
    const n = Math.min(ROW_MAX, Math.floor(len / size) + 1);
    const dirX = horizontal ? Math.sign(x - this.sx) || 1 : 0;
    const dirY = horizontal ? 0 : Math.sign(y - this.sy) || 1;
    let next = doc;
    const placed: Item[] = [];
    let skipped = 0;
    const owner = this.host.owner();
    for (let i = 0; i < n; i++) {
      const px = this.sx - back + dirX * i * size;
      const py = this.sy - back + dirY * i * size;
      if (!this.fits(what, foot, occ, px, py)) {
        skipped++;
        continue;
      }
      const before = next;
      if (what.kind === 'field') next = addField(next, px, py, this.host.amount());
      else if (what.kind === 'feature') next = addFeature(next, what.name, px, py);
      else if (what.kind === 'class') next = addPlaced(next, owner, what.name, px, py);
      if (next === before) {
        skipped++;
        continue;
      }
      if (what.kind === 'feature') {
        placed.push({ kind: 'feature', i: next.features.length - 1 });
        occ.markFeature(what.name, px, py);
      } else {
        placed.push({ kind: 'object', i: next.objects.length - 1 });
        if (what.kind === 'field') occ.markField(px, py);
        else if (foot?.structure) occ.markBuilding(foot, px, py);
      }
    }
    this.refreshGhost();
    if (placed.length === 0) return void this.host.notice(skipped ? 'That does not fit there: it is off the map, on rock or liquid it cannot use, or overlapping something.' : 'Nothing was placed.');
    if (skipped) this.host.notice(`${skipped} did not fit and were left out.`);
    this.host.commit(next, placed);
  }

  /** Double click: finishes a path being drawn. */
  doubleClick(): void {
    if (this.mode.kind === 'place' && this.mode.what.kind === 'path') this.finishPath();
  }

  /** Makes the path being drawn a path of the level. */
  finishPath(): void {
    const points = this.pathPoints.slice();
    this.pathPoints.length = 0;
    this.refreshGhost();
    if (!points.length) return;
    const doc = this.host.doc();
    const next = addPath(doc, points);
    if (next === doc) return void this.host.notice(`A level has at most ${LEVEL_CAPS.paths} paths.`);
    this.host.commit(next, [{ kind: 'path', i: next.paths.length - 1 }]);
  }

  // --- keys ----------------------------------------------------------------------------------

  /** Takes the last point back off a path being drawn. */
  backspace(): boolean {
    if (!this.pathPoints.length) return false;
    this.pathPoints.pop();
    this.refreshGhost();
    return true;
  }

  deleteSelection(): boolean {
    if (!this.selection.length || this.drag !== NONE) return false;
    const doc = this.host.doc();
    const next = deleteItems(doc, this.selection);
    this.host.commit(next, []);
    return next !== doc;
  }

  copySelection(): boolean {
    return this.copyOf(this.selection);
  }

  /** Puts some items (the right-click menu's targets, not necessarily the selection) in the copy buffer. */
  copyOf(items: readonly Item[]): boolean {
    const clip = copyItems(this.host.doc(), items);
    if (!clip) return false;
    this.clip = clip;
    return true;
  }

  get hasClip(): boolean {
    return this.clip !== null;
  }

  /** Pastes the copied things so their top-left corner lands on the given tile, else the pointer's (the clip's own place without either). */
  paste(at?: { x: number; y: number }): boolean {
    if (!this.clip) return false;
    const doc = this.host.doc();
    const x = at ? at.x : this.hasHover ? this.hoverX : this.clip.x;
    const y = at ? at.y : this.hasHover ? this.hoverY : this.clip.y;
    const pasted = pasteClip(doc, this.clip, x, y);
    if (pasted.doc === doc) {
      this.host.notice('Nothing from the clipboard fits at that place on the map.');
      return false;
    }
    this.host.commit(pasted.doc, pasted.items);
    return true;
  }
}
