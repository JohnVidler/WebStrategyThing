import type { PaletteItem } from './palette';

/**
 * Thumbnails for the palette, each made once and kept as a data URL (never per frame). Units and buildings are drawn by the game's
 * own renderer (`setClassIconSource`: the same art as the in-game sprites); terrain, resource, feature and markup icons are small
 * 2D-canvas drawings in the game's colours. Anything that cannot be drawn (no canvas, no renderer yet, a class with no art) keeps
 * the glyph tile the palette starts with.
 */

/** Pixels of an icon's canvas; shown at half this size so it stays sharp on dense screens. */
const PX = 80;

type ClassIconSource = (parts: readonly string[]) => Promise<string>;
let classSource: ClassIconSource | undefined;
const urls = new Map<string, string | Promise<string | undefined>>();

/** Gives the palette a way to draw a class's art (the editor passes its renderer). Icons asked for before this are drawn again on the next palette build. */
export function setClassIconSource(source: ClassIconSource | undefined): void {
  classSource = source;
  for (const [k, v] of urls) if (k.startsWith('class:') && typeof v !== 'string') urls.delete(k);
}

const canvasOk = (): boolean => typeof document !== 'undefined' && typeof document.createElement === 'function';

function paint(draw: (c: CanvasRenderingContext2D) => void): string | undefined {
  if (!canvasOk()) return undefined;
  try {
    const cv = document.createElement('canvas');
    cv.width = cv.height = PX;
    const c = cv.getContext('2d');
    if (!c) return undefined;
    draw(c);
    return cv.toDataURL('image/png');
  } catch {
    return undefined;
  }
}

/** The icon of an item: a data URL now, a promise of one (classes), or undefined when there is nothing to draw (use the glyph). */
export function iconOf(item: PaletteItem): string | Promise<string | undefined> | undefined {
  const icon = item.icon;
  if (!icon || icon.kind === 'glyph') return undefined;
  const key = icon.kind === 'class' ? `class:${icon.parts.join(',')}` : icon.kind === 'image' ? icon.url : `${icon.kind}:${item.id}:${item.swatch}`;
  const hit = urls.get(key);
  if (hit !== undefined) return hit;
  let made: string | Promise<string | undefined> | undefined;
  if (icon.kind === 'image') made = icon.url;
  else if (icon.kind === 'class') {
    if (!classSource) return undefined;
    made = classSource(icon.parts).catch(() => undefined);
  } else if (icon.kind === 'terrain') made = paint((c) => drawTerrain(c, item.id, icon.elevation, item.swatch));
  else if (icon.kind === 'field') made = paint(drawField);
  else if (icon.kind === 'feature') made = paint((c) => drawFeature(c, icon.name));
  else made = paint((c) => drawMarkup(c, icon.mode));
  if (made !== undefined) urls.set(key, made);
  return made;
}

const S = PX;
const shade = (hex: string, k: number): string => {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number): number => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${ch((n >> 16) & 255)} ${ch((n >> 8) & 255)} ${ch(n & 255)})`;
};

function drawTerrain(c: CanvasRenderingContext2D, id: string, elevation: number, base: string): void {
  c.fillStyle = base;
  c.fillRect(0, 0, S, S);
  if (elevation > 0) {
    // Rock: a bevelled block, lit from the top left, with its height in tiles.
    c.fillStyle = shade(base, 1.25);
    c.beginPath(); c.moveTo(0, 0); c.lineTo(S, 0); c.lineTo(S - 12, 12); c.lineTo(12, 12); c.lineTo(12, S - 12); c.lineTo(0, S); c.closePath(); c.fill();
    c.fillStyle = shade(base, 0.7);
    c.beginPath(); c.moveTo(S, S); c.lineTo(0, S); c.lineTo(12, S - 12); c.lineTo(S - 12, S - 12); c.lineTo(S - 12, 12); c.lineTo(S, 0); c.closePath(); c.fill();
    c.fillStyle = elevation > 4 ? '#14181d' : '#e8edf3';
    c.font = 'bold 30px sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(String(elevation), S / 2, S / 2 + 2);
  } else if (id === 'ground') {
    c.fillStyle = 'rgb(255 255 255 / 0.12)';
    for (const [x, y] of [[14, 18], [40, 10], [64, 24], [24, 46], [52, 52], [70, 66], [12, 68], [38, 70]]) c.fillRect(x, y, 4, 4);
  } else if (id === 'void') {
    const g = c.createRadialGradient(S / 2, S / 2, 6, S / 2, S / 2, S * 0.7);
    g.addColorStop(0, '#000000');
    g.addColorStop(1, '#232a35');
    c.fillStyle = g;
    c.fillRect(0, 0, S, S);
  } else if (id === 'lava') {
    c.fillStyle = '#3a1a10';
    for (const [x, y, w, h] of [[6, 8, 26, 16], [46, 30, 28, 18], [14, 54, 22, 16]]) c.fillRect(x, y, w, h);
    c.strokeStyle = '#ffb36b';
    c.lineWidth = 4;
    c.beginPath(); c.moveTo(34, 14); c.lineTo(44, 34); c.lineTo(40, 52); c.lineTo(58, 70); c.stroke();
  } else {
    // Water: lighter ripples; deep water is darker with fewer.
    c.strokeStyle = shade(base, 1.6);
    c.lineWidth = 4;
    c.lineCap = 'round';
    const rows = id === 'deep' ? [30, 58] : [16, 40, 64];
    for (const y of rows) {
      c.beginPath();
      c.moveTo(8, y); c.quadraticCurveTo(22, y - 10, 36, y); c.quadraticCurveTo(50, y + 10, 64, y);
      c.stroke();
    }
  }
  c.strokeStyle = 'rgb(255 255 255 / 0.18)';
  c.lineWidth = 2;
  c.strokeRect(1, 1, S - 2, S - 2);
}

/** A matter field: the game's pale-green crystals on dusty ground. */
function drawField(c: CanvasRenderingContext2D): void {
  c.fillStyle = '#22302c';
  c.fillRect(0, 0, S, S);
  const g = c.createRadialGradient(S / 2, S / 2, 4, S / 2, S / 2, S * 0.55);
  g.addColorStop(0, 'rgb(126 224 181 / 0.35)');
  g.addColorStop(1, 'rgb(126 224 181 / 0)');
  c.fillStyle = g;
  c.fillRect(0, 0, S, S);
  const crystal = (cx: number, cy: number, w: number, h: number, tone: string): void => {
    c.fillStyle = tone;
    c.strokeStyle = '#1b3a30';
    c.lineWidth = 2;
    c.beginPath(); c.moveTo(cx, cy - h); c.lineTo(cx + w, cy - h * 0.2); c.lineTo(cx + w * 0.6, cy + h * 0.5); c.lineTo(cx - w * 0.6, cy + h * 0.5); c.lineTo(cx - w, cy - h * 0.2); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = 'rgb(255 255 255 / 0.35)';
    c.beginPath(); c.moveTo(cx, cy - h); c.lineTo(cx - w, cy - h * 0.2); c.lineTo(cx - w * 0.2, cy + h * 0.1); c.closePath(); c.fill();
  };
  crystal(24, 48, 11, 20, '#5fcf9b');
  crystal(54, 52, 12, 22, '#7ee0b5');
  crystal(40, 36, 10, 18, '#c4f5de');
}

function drawFeature(c: CanvasRenderingContext2D, name: string): void {
  const roof = '#7b828c', dark = '#5d636c', light = '#a3a9b2', edge = '#2b2f36';
  c.fillStyle = '#242b34';
  c.fillRect(0, 0, S, S);
  c.lineWidth = 3;
  c.strokeStyle = edge;
  if (name === 'vent') {
    const slab = (h: number): void => {
      const k = h * 0.28, m = S / 2;
      c.beginPath();
      c.moveTo(m - h + k, m - h); c.lineTo(m + h - k, m - h); c.lineTo(m + h, m - h + k); c.lineTo(m + h, m + h - k); c.lineTo(m + h - k, m + h); c.lineTo(m - h + k, m + h); c.lineTo(m - h, m + h - k); c.lineTo(m - h, m - h + k); c.closePath();
    };
    slab(30); c.fillStyle = '#2a2420'; c.fill(); c.strokeStyle = '#8c8174'; c.stroke();
    slab(18); c.fillStyle = '#0d0b0a'; c.fill(); c.strokeStyle = '#6b6258'; c.stroke();
    slab(9); c.fillStyle = 'rgb(255 179 107 / 0.55)'; c.fill();
    c.fillStyle = 'rgb(232 238 243 / 0.55)';
    for (const [x, y, r] of [[34, 22, 7], [46, 14, 9], [40, 30, 5]]) { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); }
  } else if (name === 'tank') {
    c.fillStyle = light; c.beginPath(); c.arc(S / 2, S / 2, 28, 0, Math.PI * 2); c.fill(); c.strokeStyle = edge; c.stroke();
    c.strokeStyle = dark; c.beginPath(); c.arc(S / 2, S / 2, 20, 0, Math.PI * 2); c.stroke();
    c.fillStyle = dark; c.beginPath(); c.arc(33, 33, 6, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.moveTo(46, 42); c.lineTo(64, 56); c.stroke();
  } else if (name === 'hall') {
    c.fillStyle = roof; c.fillRect(8, 20, 64, 40); c.strokeStyle = edge; c.strokeRect(8, 20, 64, 40);
    c.fillStyle = light; c.fillRect(8, 20, 64, 12);
    c.fillStyle = dark; c.fillRect(34, 40, 12, 20); c.fillRect(14, 38, 10, 10); c.fillRect(56, 38, 10, 10);
  } else if (name === 'ruin') {
    c.fillStyle = '#6f6a64';
    for (const [x, y, w, h] of [[10, 44, 24, 22], [40, 20, 18, 30], [48, 54, 22, 14], [18, 18, 14, 14]]) { c.fillRect(x, y, w, h); c.strokeRect(x, y, w, h); }
    c.fillStyle = 'rgb(255 255 255 / 0.15)';
    c.fillRect(10, 44, 24, 5); c.fillRect(40, 20, 18, 5);
  } else {
    // A shack, or any scenery with no drawing of its own: a pitched roof.
    c.fillStyle = roof; c.fillRect(14, 20, 52, 44); c.strokeStyle = edge; c.strokeRect(14, 20, 52, 44);
    c.fillStyle = light; c.fillRect(14, 20, 26, 44);
    c.beginPath(); c.moveTo(40, 20); c.lineTo(40, 64); c.stroke();
    c.fillStyle = dark; c.fillRect(46, 26, 9, 9); c.strokeRect(46, 26, 9, 9);
  }
}

function drawMarkup(c: CanvasRenderingContext2D, mode: string): void {
  c.fillStyle = '#1b222b';
  c.fillRect(0, 0, S, S);
  c.lineWidth = 4;
  c.lineJoin = 'round';
  if (mode === 'region') {
    c.fillStyle = 'rgb(63 185 122 / 0.22)';
    c.fillRect(10, 16, 60, 48);
    c.strokeStyle = '#3fb97a';
    c.setLineDash([9, 6]);
    c.strokeRect(10, 16, 60, 48);
  } else if (mode === 'marker') {
    c.fillStyle = '#e0b341';
    c.beginPath(); c.moveTo(40, 10); c.lineTo(62, 40); c.lineTo(40, 70); c.lineTo(18, 40); c.closePath(); c.fill();
    c.fillStyle = '#1b222b';
    c.beginPath(); c.arc(40, 40, 6, 0, Math.PI * 2); c.fill();
  } else if (mode === 'path') {
    const pts = [[12, 62], [30, 30], [50, 46], [68, 14]];
    c.strokeStyle = '#c77dff';
    c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke();
    c.fillStyle = '#c77dff';
    for (const [x, y] of pts) c.fillRect(x - 6, y - 6, 12, 12);
  } else {
    // Select: a pointer arrow.
    c.fillStyle = '#4ea1ff';
    c.strokeStyle = '#0d2540';
    c.lineWidth = 3;
    c.beginPath(); c.moveTo(20, 10); c.lineTo(20, 62); c.lineTo(32, 50); c.lineTo(42, 70); c.lineTo(50, 66); c.lineTo(40, 46); c.lineTo(56, 46); c.closePath(); c.fill(); c.stroke();
  }
}
