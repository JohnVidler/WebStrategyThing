import type { LevelDoc } from '@wst/engine';
import type { MapTool } from './mapTool';
import { itemBox, type Item } from './objects';
import type { TriggerLink } from './triggers';

/**
 * What the editor draws on its 2D overlay for placed things (the game's renderer draws the units and buildings themselves, in
 * faction colours): regions, markers and paths with their names, the outline of the selection, and the tool's ghost. `o` is the
 * screen position of tile (0, 0) and `s` the size of a tile in pixels. Drawn only when the overlay is dirty, never per pointer move.
 */

export interface View {
  readonly ox: number;
  readonly oy: number;
  readonly s: number;
}

const REGION = 'rgba(78,161,255,';
const MARKER = '#f5c542';
const PATH = '#c77dff';

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, colour: string): void {
  ctx.font = '11px sans-serif';
  ctx.fillStyle = 'rgba(14,17,22,0.75)';
  ctx.fillRect(x - 2, y - 10, ctx.measureText(text).width + 4, 13);
  ctx.fillStyle = colour;
  ctx.fillText(text, x, y);
}

export function drawMarkup(ctx: CanvasRenderingContext2D, doc: LevelDoc, v: View): void {
  const { ox, oy, s } = v;
  ctx.lineWidth = 1.5;
  for (const r of doc.regions) {
    const x = ox + r.x * s;
    const y = oy + r.y * s;
    ctx.fillStyle = `${REGION}0.12)`;
    ctx.strokeStyle = `${REGION}0.8)`;
    ctx.fillRect(x, y, r.w * s, r.h * s);
    ctx.strokeRect(x + 0.5, y + 0.5, r.w * s - 1, r.h * s - 1);
    label(ctx, r.name, x + 3, y + 12, '#9fd0ff');
  }
  for (const p of doc.paths) {
    ctx.strokeStyle = PATH;
    ctx.fillStyle = PATH;
    ctx.beginPath();
    p.points.forEach((q, i) => {
      const x = ox + (q.x + 0.5) * s;
      const y = oy + (q.y + 0.5) * s;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    for (const q of p.points) {
      ctx.beginPath();
      ctx.arc(ox + (q.x + 0.5) * s, oy + (q.y + 0.5) * s, Math.max(2.5, s * 0.2), 0, Math.PI * 2);
      ctx.fill();
    }
    if (p.points[0]) label(ctx, p.name, ox + (p.points[0].x + 0.5) * s + 5, oy + (p.points[0].y + 0.5) * s - 5, '#e2c2ff');
  }
  for (const m of doc.markers) {
    const cx = ox + (m.x + 0.5) * s;
    const cy = oy + (m.y + 0.5) * s;
    const r = Math.max(4, s * 0.4);
    ctx.fillStyle = MARKER;
    ctx.strokeStyle = '#2a2208';
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r, cy);
    ctx.lineTo(cx, cy + r);
    ctx.lineTo(cx - r, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    label(ctx, m.name, cx + r + 3, cy + 4, '#ffe28a');
  }
}

/**
 * A pin for each trigger that names things on the map, at the middle of what it names, with a dashed line to each of them. The
 * trigger being edited is drawn bright and the rest faint.
 */
export function drawTriggerLinks(ctx: CanvasRenderingContext2D, doc: LevelDoc, v: View, links: readonly TriggerLink[], selected: number): void {
  ctx.lineWidth = 1.5;
  for (const pass of [false, true]) {
    for (const l of links) {
      const on = l.index === selected;
      if (on !== pass) continue; // the selected one last, on top
      const ends: { x: number; y: number }[] = [];
      for (const it of l.items) {
        const b = itemBox(doc, it);
        if (b) ends.push({ x: v.ox + (b.x + b.w / 2) * v.s, y: v.oy + (b.y + b.h / 2) * v.s });
      }
      if (!ends.length) continue;
      const hx = ends.reduce((a, p) => a + p.x, 0) / ends.length;
      const hy = ends.reduce((a, p) => a + p.y, 0) / ends.length;
      ctx.globalAlpha = on ? 1 : 0.4;
      ctx.strokeStyle = '#ffd92c';
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      for (const p of ends) {
        ctx.moveTo(hx, hy);
        ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ffd92c';
      ctx.beginPath();
      ctx.arc(hx, hy, 5, 0, Math.PI * 2);
      ctx.fill();
      label(ctx, l.name, hx + 8, hy + 4, '#ffe98a');
    }
  }
  ctx.globalAlpha = 1;
}

/** A bright outline round each selected thing (a path: round each of its points); `colour` for another use, such as what a trigger refers to. */
export function drawSelection(ctx: CanvasRenderingContext2D, doc: LevelDoc, v: View, selection: readonly Item[], colour = '#ffffff'): void {
  ctx.strokeStyle = colour;
  ctx.lineWidth = 2;
  for (const it of selection) {
    if (it.kind === 'path') {
      for (const q of doc.paths[it.i]?.points ?? []) ctx.strokeRect(v.ox + q.x * v.s + 1, v.oy + q.y * v.s + 1, v.s - 2, v.s - 2);
      continue;
    }
    const b = itemBox(doc, it);
    if (b) ctx.strokeRect(v.ox + b.x * v.s + 1, v.oy + b.y * v.s + 1, b.w * v.s - 2, b.h * v.s - 2);
  }
}

/** The ghost of what is being placed or moved (red where it does not fit), a box or region being dragged out, and a path being drawn. */
export function drawGhost(ctx: CanvasRenderingContext2D, tool: MapTool, v: View): void {
  const { ox, oy, s } = v;
  ctx.lineWidth = 1;
  const g = tool.ghost;
  for (let i = 0; i < tool.ghostCount; i++) {
    const k = i * 5;
    const ok = g[k + 4] === 1;
    ctx.fillStyle = ok ? 'rgba(78,161,255,0.28)' : 'rgba(255,80,70,0.38)';
    ctx.strokeStyle = ok ? 'rgba(78,161,255,0.9)' : 'rgba(255,90,80,0.95)';
    ctx.fillRect(ox + g[k] * s, oy + g[k + 1] * s, g[k + 2] * s, g[k + 3] * s);
    ctx.strokeRect(ox + g[k] * s + 0.5, oy + g[k + 1] * s + 0.5, g[k + 2] * s - 1, g[k + 3] * s - 1);
  }
  if (tool.dragRectOn) {
    const r = tool.dragRect;
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = '#ffffff';
    ctx.strokeRect(ox + r.x * s + 0.5, oy + r.y * s + 0.5, r.w * s - 1, r.h * s - 1);
    ctx.setLineDash([]);
  }
  const pts = tool.pathPoints;
  if (pts.length) {
    ctx.strokeStyle = PATH;
    ctx.fillStyle = PATH;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    pts.forEach((q, i) => (i === 0 ? ctx.moveTo : ctx.lineTo).call(ctx, ox + (q.x + 0.5) * s, oy + (q.y + 0.5) * s));
    if (tool.hasHover) ctx.lineTo(ox + (tool.hoverX + 0.5) * s, oy + (tool.hoverY + 0.5) * s);
    ctx.stroke();
    for (const q of pts) {
      ctx.beginPath();
      ctx.arc(ox + (q.x + 0.5) * s, oy + (q.y + 0.5) * s, Math.max(3, s * 0.25), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
