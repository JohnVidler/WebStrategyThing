/**
 * Builds the mothership's mesh out of flat convex faces. Every face carries what the shader needs to draw it like the
 * units' art: a dark rim, a lit edge on the side facing the sun, and a surface pattern. Ship space is x towards the bow,
 * y to starboard and z up towards the camera, in ship pixels.
 */

export type Point = readonly [number, number, number];
export type Flat = readonly [number, number];

/** Surface patterns; the numbers are read by the fragment shader (`shaders.ts`). */
export const Surface = { Plain: 0, Plates: 1, Ribs: 2, Windows: 3, Radiator: 4, Hazard: 5, LitWall: 6, Deck: 7, Tube: 8 } as const;
export type SurfaceKind = (typeof Surface)[keyof typeof Surface];

export interface Paint {
  readonly colour: number;
  readonly surface?: SurfaceKind;
  /** 0..1: how much the face shines by itself. */
  readonly glow?: number;
  /** Set false to leave out the dark rim (round things made of many narrow faces). */
  readonly rim?: boolean;
}

export interface BlockPaint extends Paint {
  /** Width of the sloped edge round the top. */
  readonly chamfer?: number;
  /** Paint for the walls; the top's without its pattern when left out. */
  readonly side?: Paint;
}

/** Bytes per vertex: position f32x3, normal + surface i8x4, edge normal i8x4, colour + glow u8x4, edge distance f32, pattern position f32x2. */
export const STRIDE = 36;
/** Distance to an edge that has no rim: far enough that the shader never draws one. */
const NO_RIM = 1e4;

/** The sides of a bar that show from above, as corners: its top and both flanks. */
const BAR_SIDES = [[-1, 1, 1, 1], [1, 1, 1, -1], [-1, -1, -1, 1]] as const;

export class MeshBuilder {
  private buffer = new ArrayBuffer(1 << 20);
  private view = new DataView(this.buffer);
  count = 0;

  /** `closed` also builds undersides and whole tubes, for views from beside or below (`outside.ts`, the blueprint); the menu only ever looks down. */
  /** `close` says which places will be seen from a few metres away: blocks there get their edges and corners taken off, and round things are round. */
  constructor(private readonly closed = false, private readonly close: (x: number, y: number) => boolean = () => false) {}

  /** The finished vertices, `STRIDE` bytes each. */
  finish(): Uint8Array<ArrayBuffer> {
    return new Uint8Array(this.buffer, 0, this.count * STRIDE);
  }

  private vertex(p: Point, n: Point, surface: number, e: Point, paint: Paint, edge: number, u: number, v: number): void {
    if ((this.count + 1) * STRIDE > this.buffer.byteLength) {
      const bigger = new ArrayBuffer(this.buffer.byteLength * 2);
      new Uint8Array(bigger).set(new Uint8Array(this.buffer));
      this.buffer = bigger;
      this.view = new DataView(bigger);
    }
    const o = this.count++ * STRIDE;
    const d = this.view;
    for (let i = 0; i < 3; i++) {
      d.setFloat32(o + i * 4, p[i], true);
      d.setInt8(o + 12 + i, Math.round(n[i] * 127));
      d.setInt8(o + 16 + i, Math.round(e[i] * 127));
      d.setUint8(o + 20 + i, (paint.colour >> (16 - i * 8)) & 0xff);
    }
    d.setInt8(o + 15, surface);
    d.setUint8(o + 23, Math.round((paint.glow ?? 0) * 255));
    d.setFloat32(o + 24, edge, true);
    d.setFloat32(o + 28, u, true);
    d.setFloat32(o + 32, v, true);
  }

  /** A flat convex face; `out` is any direction on its outer side. */
  face(points: readonly Point[], out: Point, paint: Paint): void {
    const n = points.length;
    let nx = 0, ny = 0, nz = 0, cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < n; i++) {
      const a = points[i], b = points[(i + 1) % n];
      nx += (a[1] - b[1]) * (a[2] + b[2]);
      ny += (a[2] - b[2]) * (a[0] + b[0]);
      nz += (a[0] - b[0]) * (a[1] + b[1]);
      cx += a[0] / n;
      cy += a[1] / n;
      cz += a[2] / n;
    }
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-6) return;
    const flip = nx * out[0] + ny * out[1] + nz * out[2] < 0 ? -1 : 1;
    const normal: Point = [(nx / len) * flip, (ny / len) * flip, (nz / len) * flip];
    const centre: Point = [cx, cy, cz];
    const surface = paint.surface ?? Surface.Plain;
    // The pattern lies in the plane the face is closest to.
    const [ax, ay, az] = normal.map(Math.abs);
    const uv = (p: Point): Flat => (az >= ax && az >= ay ? [p[0], p[1]] : ay >= ax ? [p[0], p[2]] : [p[1], p[2]]);
    if (paint.rim === false) {
      // No rim, so no need for the distance to it: the fewest triangles will do.
      for (let i = 1; i + 1 < n; i++) for (const p of [points[0], points[i], points[i + 1]]) this.vertex(p, normal, surface, [1, 0, 0], paint, NO_RIM, ...uv(p));
      return;
    }
    const [cu, cv] = uv(centre);
    // A fan round the centre: within each triangle the distance to its outer edge is linear, so the rim comes out exact.
    for (let i = 0; i < n; i++) {
      const a = points[i], b = points[(i + 1) % n];
      const ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2];
      const el = Math.hypot(ex, ey, ez);
      if (el < 1e-6) continue;
      const t = ((cx - a[0]) * ex + (cy - a[1]) * ey + (cz - a[2]) * ez) / (el * el);
      const ox = a[0] + ex * t - cx, oy = a[1] + ey * t - cy, oz = a[2] + ez * t - cz;
      const d = Math.hypot(ox, oy, oz) || 1;
      const e: Point = [ox / d, oy / d, oz / d];
      const [au, av] = uv(a);
      const [bu, bv] = uv(b);
      this.vertex(centre, normal, surface, e, paint, d, cu, cv);
      this.vertex(a, normal, surface, e, paint, 0, au, av);
      this.vertex(b, normal, surface, e, paint, 0, bu, bv);
    }
  }

  /** An upright block with a convex outline, from `z0` up to `z1`. Its underside is left out: the camera never sees it. */
  prism(shape: readonly Flat[], z0: number, z1: number, paint: BlockPaint): void {
    let outline = shape, c = paint.chamfer ?? 0;
    // Strips where corners were taken off: every second side of the outline.
    let cut = false;
    if (shape.length < 8 && this.close(shape[0][0], shape[0][1])) {
      const least = Math.min(...shape.map((p, i) => Math.hypot(shape[(i + 1) % shape.length][0] - p[0], shape[(i + 1) % shape.length][1] - p[1])), (z1 - z0) * 2);
      const off = Math.min(1.8, least * 0.09);
      if (off > 0.25) {
        outline = shape.flatMap((p, i) => [shape[(i + shape.length - 1) % shape.length], shape[(i + 1) % shape.length]].map((q): Flat => {
          const k = off / Math.hypot(q[0] - p[0], q[1] - p[1]);
          return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
        }));
        c = Math.max(c, off);
        cut = true;
      }
    }
    const top = c > 0 ? inset(outline, c) : outline;
    const shoulder = z1 - Math.min(c, (z1 - z0) * 0.8);
    const side = paint.side ?? { colour: paint.colour, glow: paint.glow, rim: paint.rim };
    const n = outline.length;
    let mx = 0, my = 0;
    for (const p of outline) {
      mx += p[0] / n;
      my += p[1] / n;
    }
    for (let i = 0; i < n; i++) {
      const a = outline[i], b = outline[(i + 1) % n];
      const ta = top[i], tb = top[(i + 1) % n];
      const out: Point = [(a[0] + b[0]) / 2 - mx, (a[1] + b[1]) / 2 - my, 0];
      this.face([[a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], shoulder], [a[0], a[1], shoulder]], out, cut && i % 2 === 0 ? { ...side, surface: Surface.Plain, rim: false } : side);
      if (c > 0) this.face([[a[0], a[1], shoulder], [b[0], b[1], shoulder], [tb[0], tb[1], z1], [ta[0], ta[1], z1]], [out[0], out[1], 1], { colour: paint.colour, glow: paint.glow });
    }
    this.face(top.map((p): Point => [p[0], p[1], z1]), [0, 0, 1], paint);
    if (this.closed) this.face(outline.map((p): Point => [p[0], p[1], z0]), [0, 0, -1], side);
  }

  box(x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, paint: BlockPaint): void {
    this.prism([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], z0, z1, paint);
  }

  /** A round upright block. */
  drum(x: number, y: number, r: number, z0: number, z1: number, paint: BlockPaint, facets = 16): void {
    const sides = this.close(x, y) && r > 1.5 ? Math.max(facets, 32) : facets;
    const outline: Flat[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      outline.push([x + Math.cos(a) * r, y + Math.sin(a) * r]);
    }
    this.prism(outline, z0, z1, { ...paint, side: paint.side ?? { colour: paint.colour, rim: false } });
  }

  /** A body of revolution lying along x: `profile` is [x, radius] from one end to the other. Only its upper part is built, unless it is `whole`: for things seen from low down or end on, like an engine bell. */
  lathe(y: number, z: number, profile: readonly Flat[], paint: Paint, facets = 12, whole = this.closed): void {
    const sides = this.close((profile[0][0] + profile[profile.length - 1][0]) / 2, y) ? facets * 3 : facets;
    const sweep = Math.PI * (whole ? 2 : 1.2), first = whole ? 0 : -Math.PI * 0.1;
    const ring = (x: number, r: number, i: number): Point => {
      const a = first + (i / sides) * sweep;
      return [x, y + Math.cos(a) * r, z + Math.sin(a) * r];
    };
    for (let s = 0; s + 1 < profile.length; s++) {
      const [x0, r0] = profile[s], [x1, r1] = profile[s + 1];
      for (let i = 0; i < sides; i++) {
        const a = first + ((i + 0.5) / sides) * sweep;
        const lean = (r0 - r1) / (Math.abs(x1 - x0) + 1e-3) * Math.sign(x1 - x0 || 1);
        this.face([ring(x0, r0, i), ring(x1, r1, i), ring(x1, r1, i + 1), ring(x0, r0, i + 1)], [lean, Math.cos(a), Math.sin(a)], { ...paint, rim: false });
      }
    }
  }

  /** A square bar between two points, without its underside. */
  bar(a: Point, b: Point, width: number, paint: Paint): void {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const flat = Math.hypot(dx, dy);
    // Across the bar in the deck plane, and the direction square to both.
    const s: Point = flat < 1e-6 ? [1, 0, 0] : [-dy / flat, dx / flat, 0];
    const up: Point = [(dy * s[2] - dz * s[1]) / len, (dz * s[0] - dx * s[2]) / len, (dx * s[1] - dy * s[0]) / len];
    const u: Point = up[2] < 0 ? [-up[0], -up[1], -up[2]] : up;
    const h = width / 2;
    const at = (p: Point, i: number, j: number): Point => [p[0] + (s[0] * i + u[0] * j) * h, p[1] + (s[1] * i + u[1] * j) * h, p[2] + (s[2] * i + u[2] * j) * h];
    if (width > 1.5 && this.close((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) {
      // A tube as wide as the bar.
      const sides = width > 5 ? 16 : 8, r = 1 / Math.cos(Math.PI / sides);
      for (let k = 0; k < sides; k++) {
        const [p, q] = [k - 0.5, k + 0.5].map((t) => (t / sides) * Math.PI * 2);
        const mid = (k / sides) * Math.PI * 2, i = Math.cos(mid), j = Math.sin(mid);
        this.face([at(a, Math.cos(p) * r, Math.sin(p) * r), at(b, Math.cos(p) * r, Math.sin(p) * r), at(b, Math.cos(q) * r, Math.sin(q) * r), at(a, Math.cos(q) * r, Math.sin(q) * r)], [s[0] * i + u[0] * j, s[1] * i + u[1] * j, s[2] * i + u[2] * j], { ...paint, rim: false });
      }
      return;
    }
    for (const [i0, j0, i1, j1] of this.closed ? [...BAR_SIDES, [-1, -1, 1, -1]] : BAR_SIDES) {
      const out: Point = [s[0] * (i0 + i1) + u[0] * (j0 + j1), s[1] * (i0 + i1) + u[1] * (j0 + j1), s[2] * (i0 + i1) + u[2] * (j0 + j1)];
      this.face([at(a, i0, j0), at(b, i0, j0), at(b, i1, j1), at(a, i1, j1)], out, { ...paint, rim: false });
    }
  }

  /** A lattice girder between two points: two chords on top, two below, and zigzag bracing on the top and both sides. */
  truss(a: Point, b: Point, width: number, depth: number, bars: number, paint: Paint): void {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const flat = Math.hypot(dx, dy) || 1;
    const sx = (-dy / flat) * width * 0.5, sy = (dx / flat) * width * 0.5;
    const at = (t: number, side: number, low: number): Point => [a[0] + dx * t + sx * side, a[1] + dy * t + sy * side, a[2] + (b[2] - a[2]) * t - low * depth];
    for (const side of [-1, 1]) for (const low of [0, 1]) this.bar(at(0, side, low), at(1, side, low), bars, paint);
    const bays = Math.max(1, Math.round(flat / width));
    for (let i = 0; i < bays; i++) {
      const t0 = i / bays, t1 = (i + 1) / bays;
      const s = i % 2 ? 1 : -1;
      this.bar(at(t0, s, 0), at(t1, -s, 0), bars * 0.7, paint);
      this.bar(at(t1, -1, 0), at(t1, 1, 0), bars * 0.7, paint);
      for (const side of [-1, 1]) this.bar(at(t0, side, i % 2), at(t1, side, 1 - (i % 2)), bars * 0.7, paint);
    }
  }
}

/** Moves every edge of a convex outline inwards by `d`. */
export function inset(outline: readonly Flat[], d: number): Flat[] {
  const n = outline.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = outline[i], b = outline[(i + 1) % n];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const turn = area > 0 ? 1 : -1;
  return outline.map((p, i) => {
    const a = outline[(i + n - 1) % n], b = outline[(i + 1) % n];
    const l1 = Math.hypot(p[0] - a[0], p[1] - a[1]), l2 = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const n1: Flat = [(-(p[1] - a[1]) / l1) * turn, ((p[0] - a[0]) / l1) * turn];
    const n2: Flat = [(-(b[1] - p[1]) / l2) * turn, ((b[0] - p[0]) / l2) * turn];
    const k = d / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k];
  });
}
