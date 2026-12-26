/**
 * Draws many models made with the mothership's `MeshBuilder` in an oblique view, instanced, with one sun shadow map over what
 * is visible and additive glows. Model space: 100 units to a tile, x forward, y right, z up, ground 0.
 * Paint a face in the owner's colour with `colour: team(shade)`.
 *
 * A scene draws on a WebGL2 canvas of its own (`create`), or into textures in another renderer's context (`shared`).
 */
import { MeshBuilder, STRIDE } from '../mothership/builder';
import { CASTER_FLOATS, INSTANCE_FLOATS, SUN, UNITS_PER_TILE, casterMoved, emptyBounds, fitShadow, growBounds, inView, packInstances, shadowArea, shadowPixelsFor, type Bounds, type Camera, type Instance, type ShadowArea } from './math';
import { SharedTargets, yieldContext, type GlHost } from './shared';
import { BLUR_FRAGMENT, BLUR_VERTEX, DATA_WIDTH, GLOW_FRAGMENT, GLOW_VERTEX, MESH_FRAGMENT, MESH_VERTEX, SHADOW_FRAGMENT, SHADOW_VERTEX } from './shaders';

export { MeshBuilder, Surface, type BlockPaint, type Flat, type Paint, type Point } from '../mothership/builder';
export { SUN, UNITS_PER_TILE, placeChild, project, type Camera, type Instance } from './math';

/** Drawn at most this many canvas px per CSS px. */
const MAX_DENSITY = 1.5;
/** Instances in one row of the instance texture, four texels each. */
const PER_ROW = DATA_WIDTH / 4;
/** Floats per glow vertex: corner, position, colour + power, radius. */
const GLOW_FLOATS = 10;

/** The owner's colour, darkened to `shade` (up to 1), for a `Paint.colour`. */
export function team(shade = 1): number {
  const v = Math.max(1, Math.round(shade * 255));
  return (v << 16) | v;
}

export interface Mesh {
  readonly vertices: Uint8Array<ArrayBuffer>;
  readonly count: number;
}

/** Runs `build` on a new `MeshBuilder` and returns the finished mesh. */
export function mesh(build: (m: MeshBuilder) => void): Mesh {
  const m = new MeshBuilder();
  build(m);
  // A copy: the builder's own buffer is a megabyte or more, too much to keep for every mesh.
  return { vertices: m.finish().slice(), count: m.count };
}

export interface GlowSpot {
  /** Model units. */
  readonly at: readonly [number, number, number];
  readonly colour: number;
  readonly radius: number;
  /** About 1; above it the middle goes white. */
  readonly power?: number;
}

export interface ModelOptions {
  /** Model units per unit of the surface patterns, whose sizes are the mothership's (ribs every 14, plates 46 wide): 1 by default, smaller for finer detail. */
  readonly pattern?: number;
  readonly glows?: readonly GlowSpot[];
  /**
   * The disc of a fast rotor, centred on the model's origin: drawn after the solid things, see-through, with faint streaks
   * that turn with its heading. Only its up-facing faces show; their colour tints it a little. With `castShadow` it lays a
   * faint even shadow on ground at height 0.
   */
  readonly blur?: boolean;
  /** A see-through layer on the ground (crystal crust): blended over the solid things, casting no shadow. */
  readonly decal?: boolean;
  /** False for flat ground that need not throw a shadow. */
  readonly castShadow?: boolean;
}

export interface DrawOptions {
  /** How many of the instances to draw, when the array is a reused pool. */
  readonly count?: number;
  /** 0 is night (deep blue, glows bright), 1 is full day. */
  readonly day?: number;
  /** Seconds, for moving surfaces (liquids): 0 (the default) holds them still. */
  readonly time?: number;
  /** An opaque 0xrrggbb to clear to; left out, the picture is transparent where nothing is drawn. */
  readonly clear?: number;
  /** Only what is higher than this is drawn (tiles): for a picture of what stands, without the ground. */
  readonly above?: number;
  /** False leaves the glows out. */
  readonly glows?: boolean;
  /** Glows add light to the picture without making it any more solid. */
  readonly additive?: boolean;
  /** A shared scene's picture to draw into, 0 or 1 (`picture`); 0 by default. */
  readonly into?: number;
}

export interface SceneOptions {
  /** Called once if the browser takes the graphics context away. Dispose of the scene and make a new one (on a new canvas), adding the models again. */
  readonly onLost?: () => void;
  /** Canvas px per CSS px at most: 1.5 by default, however dense the screen. */
  readonly maxDensity?: number;
}

/** What one `draw` did, for measuring. */
export interface DrawStats {
  /** Instances drawn after culling. */
  instances: number;
  triangles: number;
}

interface Model {
  readonly mesh: WebGLVertexArrayObject;
  readonly vertices: number;
  readonly glow?: WebGLVertexArrayObject;
  readonly glows: number;
  readonly pattern: number;
  readonly casts: boolean;
  readonly decal: boolean;
  /** The highest vertex, model units. */
  readonly top: number;
  /** For a blur disc: its radius in model units. */
  readonly blur?: number;
  readonly bounds: Bounds;
  readonly buffers: readonly WebGLBuffer[];
}

const NO_OPTIONS: DrawOptions = {};

function compile(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const program = gl.createProgram();
  for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const shaders = gl.getAttachedShaders(program) ?? [];
    throw new Error(`gfx shader: ${gl.getProgramInfoLog(program)} ${shaders.map((s) => gl.getShaderInfoLog(s)).join(' ')}`);
  }
  return program;
}

export class GfxScene {
  /** Set once the browser has taken the graphics context away: nothing draws any more. */
  lost = false;

  /** What the last `draw` did. */
  readonly stats: DrawStats = { instances: 0, triangles: 0 };

  /** By id; a gap where a model has been removed, kept in `free` to be used again. */
  private readonly models: (Model | undefined)[] = [];
  private readonly free: number[] = [];
  private readonly shown: Instance[] = [];
  private disposed = false;
  /** The pictures of a shared scene; a scene with a canvas of its own has none. */
  private readonly targets?: SharedTargets;
  /** What is drawn into: null for the canvas. */
  private framebuffer: WebGLFramebuffer | null = null;
  private readonly lose = (): void => {
    if (this.disposed || this.lost) return;
    this.lost = true;
    this.options.onLost?.();
  };
  private readonly programs: { mesh: WebGLProgram; shadow: WebGLProgram; glow: WebGLProgram; blur: WebGLProgram };
  private readonly at: Record<string, WebGLUniformLocation | null> = {};
  /** The instances, as the vertex shaders read them (unit 1), and its size in rows. */
  private dataTexture: WebGLTexture | null = null;
  private dataRows = 0;
  private data = new Float32Array(0);
  /** What the shadow map holds: the casters' places, and how many. */
  private casters = new Float32Array(0);
  private casterCount = -1;
  /** For each model, the highest its instances reach this frame, tiles. */
  private tall = new Float32Array(0);
  private counts = new Int32Array(0);
  private starts = new Int32Array(0);
  private readonly shadowTarget: WebGLFramebuffer;
  private shadowMap: WebGLTexture | null = null;
  private shadowPixels = 0;
  private readonly shadowMatrix = new Float32Array(16);
  private readonly lastMatrix = new Float32Array(16);
  /** The last values given to uniforms that a second picture of the same frame may or may not change. */
  private shownDay = NaN;
  private shownTime = NaN;
  private shownAbove = NaN;
  /** Which programs have had this frame's camera. */
  private glowSet = false;
  private blurSet = false;
  private readonly area: ShadowArea = { x0: 0, y0: 0, x1: 0, y1: 0, top: 0 };
  private readonly fit = { texel: 0, depth: 0 };
  private width = 0;
  private height = 0;
  private camera: Camera | undefined;
  private stale = true;

  /** A scene on `canvas` (a new one if none), or undefined where WebGL2 is missing. */
  static create(canvas: HTMLCanvasElement = document.createElement('canvas'), options: SceneOptions = {}): GfxScene | undefined {
    try {
      const gl = canvas.getContext('webgl2', { alpha: true, antialias: true });
      return gl ? new GfxScene(canvas, gl, options) : undefined;
    } catch (err) {
      console.warn('No scene:', err);
      return undefined;
    }
  }

  /**
   * A scene that draws into two textures of the host's own context, to be shown with no copy. Its graphics state is put back
   * after every call. Undefined where it cannot be made.
   */
  static shared(host: GlHost, options: SceneOptions = {}): GfxScene | undefined {
    const { gl } = host;
    if (gl.isContextLost()) return undefined;
    try {
      return new GfxScene(gl.canvas as HTMLCanvasElement, gl, options, host);
    } catch (err) {
      console.warn('No scene:', err);
      host.resetState();
      return undefined;
    }
  }

  private constructor(readonly canvas: HTMLCanvasElement, private readonly gl: WebGL2RenderingContext, private readonly options: SceneOptions, private readonly host?: GlHost) {
    canvas.addEventListener('webglcontextlost', this.lose);
    this.programs = { mesh: compile(gl, MESH_VERTEX, MESH_FRAGMENT), shadow: compile(gl, SHADOW_VERTEX, SHADOW_FRAGMENT), glow: compile(gl, GLOW_VERTEX, GLOW_FRAGMENT), blur: compile(gl, BLUR_VERTEX, BLUR_FRAGMENT) };
    for (const name of ['camera', 'screen', 'shadow', 'offset', 'sun', 'bias', 'day', 'time', 'above', 'base', 'data', 'shade']) this.at[name] = gl.getUniformLocation(this.programs.mesh, `u_${name}`);
    for (const name of ['shadow', 'base', 'data']) this.at[`cast_${name}`] = gl.getUniformLocation(this.programs.shadow, `u_${name}`);
    for (const name of ['camera', 'screen', 'day', 'base', 'data']) this.at[`glow_${name}`] = gl.getUniformLocation(this.programs.glow, `u_${name}`);
    for (const name of ['camera', 'screen', 'day', 'sun', 'ground', 'radius', 'base', 'data']) this.at[`blur_${name}`] = gl.getUniformLocation(this.programs.blur, `u_${name}`);
    // What never changes is set once: the samplers' units and the sun.
    for (const [program, prefix] of [[this.programs.mesh, ''], [this.programs.shadow, 'cast_'], [this.programs.glow, 'glow_'], [this.programs.blur, 'blur_']] as const) {
      gl.useProgram(program);
      gl.uniform1i(this.at[`${prefix}data`], 1);
    }
    gl.useProgram(this.programs.mesh);
    gl.uniform1i(this.at.shade, 0);
    gl.uniform3f(this.at.sun, SUN[0], SUN[1], SUN[2]);
    gl.useProgram(this.programs.blur);
    gl.uniform3f(this.at.blur_sun, SUN[0], SUN[1], SUN[2]);
    gl.useProgram(null);
    this.shadowTarget = gl.createFramebuffer();
    if (host) {
      this.targets = new SharedTargets(host, 2);
      host.resetState();
    }
  }

  /** A shared scene's picture `i`: the texture, once something has been drawn into it. It is replaced when the size changes. */
  picture(i: number): WebGLTexture | undefined {
    return this.targets?.textures[i];
  }

  /** The size of those textures, px. */
  get pictureWidth(): number {
    return this.targets?.width ?? 0;
  }

  get pictureHeight(): number {
    return this.targets?.height ?? 0;
  }

  /** Takes a mesh into graphics memory and returns its id for `Instance.model`. */
  add(of: Mesh, options: ModelOptions = {}): number {
    const { gl } = this;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buffers = [gl.createBuffer()];
    gl.bindBuffer(gl.ARRAY_BUFFER, buffers[0]);
    gl.bufferData(gl.ARRAY_BUFFER, of.vertices, gl.STATIC_DRAW);
    const attributes: [number, number, boolean, number][] = [[3, gl.FLOAT, false, 0], [4, gl.BYTE, true, 12], [4, gl.BYTE, true, 16], [4, gl.UNSIGNED_BYTE, true, 20], [1, gl.FLOAT, false, 24], [2, gl.FLOAT, false, 28]];
    attributes.forEach(([size, type, norm, offset], i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, type, norm, STRIDE, offset);
    });

    const view = new DataView(of.vertices.buffer, of.vertices.byteOffset);
    const bounds = emptyBounds();
    let radius = 0, top = 0;
    for (let i = 0; i < of.count; i++) {
      const o = i * STRIDE;
      radius = Math.max(radius, Math.hypot(view.getFloat32(o, true), view.getFloat32(o + 4, true)));
      top = Math.max(top, view.getFloat32(o + 8, true));
      growBounds(bounds, view.getFloat32(o, true) / UNITS_PER_TILE, view.getFloat32(o + 4, true) / UNITS_PER_TILE, view.getFloat32(o + 8, true) / UNITS_PER_TILE);
    }

    const spots = options.glows ?? [];
    for (const g of spots) growBounds(bounds, g.at[0] / UNITS_PER_TILE, g.at[1] / UNITS_PER_TILE, g.at[2] / UNITS_PER_TILE, g.radius / UNITS_PER_TILE);
    let glow: WebGLVertexArrayObject | undefined;
    if (spots.length) {
      const quads = new Float32Array(spots.length * 6 * GLOW_FLOATS);
      let o = 0;
      for (const g of spots) {
        for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [-1, 1], [1, -1], [1, 1]]) {
          quads.set([x, y, g.at[0], g.at[1], g.at[2], ((g.colour >> 16) & 255) / 255, ((g.colour >> 8) & 255) / 255, (g.colour & 255) / 255, g.power ?? 1, g.radius], o);
          o += GLOW_FLOATS;
        }
      }
      glow = gl.createVertexArray();
      gl.bindVertexArray(glow);
      buffers.push(gl.createBuffer());
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers[1]);
      gl.bufferData(gl.ARRAY_BUFFER, quads, gl.STATIC_DRAW);
      for (const [i, size, offset] of [[0, 2, 0], [1, 3, 8], [2, 4, 20], [3, 1, 36]]) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, size, gl.FLOAT, false, GLOW_FLOATS * 4, offset);
      }
    }
    gl.bindVertexArray(null);
    if (this.host) yieldContext(this.host);
    const id = this.free.pop() ?? this.models.length;
    this.models[id] = { mesh: vao, vertices: of.count, glow, glows: spots.length, pattern: options.pattern ?? 1, casts: options.castShadow !== false && !options.decal, decal: !!options.decal, blur: options.blur ? radius : undefined, bounds, buffers, top };
    // Room for twice as many, so adding one does not reallocate every time.
    if (this.models.length > this.counts.length) {
      this.counts = new Int32Array(this.models.length * 2);
      this.starts = new Int32Array(this.models.length * 2);
      this.tall = new Float32Array(this.models.length * 2);
    }
    this.stale = true;
    return id;
  }

  /** Gives a model's graphics memory back. Its id is used again by a later `add`, so drop the instances that name it. */
  remove(id: number): void {
    const m = this.models[id];
    if (!m) return;
    const { gl } = this;
    gl.deleteVertexArray(m.mesh);
    if (m.glow) gl.deleteVertexArray(m.glow);
    for (const b of m.buffers) gl.deleteBuffer(b);
    this.models[id] = undefined;
    this.free.push(id);
    this.stale = true;
  }

  private drawShadows(): void {
    const { gl, at } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget);
    gl.viewport(0, 0, this.shadowPixels, this.shadowPixels);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.programs.shadow);
    gl.uniformMatrix4fv(at.cast_shadow, false, this.shadowMatrix);
    for (let i = 0; i < this.models.length; i++) {
      const m = this.models[i];
      if (!this.counts[i] || !m?.casts || m.blur !== undefined) continue;
      gl.uniform1i(at.cast_base, this.starts[i]);
      gl.bindVertexArray(m.mesh);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, m.vertices, this.counts[i]);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
  }

  /** Packs the frame's instances into the instance texture, on unit 1, which grows to hold them. */
  private upload(count: number): void {
    const { gl } = this;
    const rows = Math.ceil(count / PER_ROW);
    gl.activeTexture(gl.TEXTURE1);
    const grown = rows > this.dataRows || !this.dataTexture;
    if (grown) {
      // Room for twice as many, so it is seldom made anew.
      this.dataRows = Math.max(8, rows * 2);
      this.data = new Float32Array(this.dataRows * PER_ROW * INSTANCE_FLOATS);
      if (this.dataTexture) gl.deleteTexture(this.dataTexture);
      this.dataTexture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.dataTexture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, DATA_WIDTH, this.dataRows);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    } else gl.bindTexture(gl.TEXTURE_2D, this.dataTexture);
    packInstances(this.shown, count, this.data, this.counts, this.starts, this.models);
    // A new texture is filled whole, so that none of it is left for the browser to clear.
    const used = grown ? this.dataRows : rows;
    if (used) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, DATA_WIDTH, used, gl.RGBA, gl.FLOAT, this.data);
    gl.activeTexture(gl.TEXTURE0);
  }

  private sizeShadows(pixels: number): void {
    if (pixels === this.shadowPixels) return;
    const { gl } = this;
    this.shadowPixels = pixels;
    if (this.shadowMap) gl.deleteTexture(this.shadowMap);
    this.shadowMap = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadowMap);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, pixels, pixels);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowMap, 0);
    gl.drawBuffers([gl.NONE]);
    this.stale = true;
  }

  /** Canvas px to a CSS px on this screen. */
  private density(): number {
    return Math.min(this.options.maxDensity ?? MAX_DENSITY, globalThis.devicePixelRatio || 1);
  }

  private backing(width: number, height: number, density: number): void {
    const { canvas } = this;
    const cw = Math.round(width * density), ch = Math.round(height * density);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
  }

  /** For a canvas on the page: shows it at `width` x `height` CSS px with a backing store to match the screen. `draw` keeps the backing store right by itself. */
  resize(width: number, height: number): void {
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.backing(width, height, this.density());
  }

  /** Draws one frame for a canvas shown at `width` x `height` CSS px. What is out of view is skipped. */
  draw(width: number, height: number, camera: Camera, instances: readonly Instance[], options: DrawOptions = NO_OPTIONS): void {
    if (this.lost) return;
    const { gl, at, shown } = this;
    const given = options.count ?? instances.length;
    const day = options.day ?? 1;
    const density = this.density();
    if (this.targets) {
      this.targets.begin();
      this.framebuffer = this.targets.framebuffer(Math.round(width * density), Math.round(height * density));
    } else this.backing(width, height, density);

    const halfWidth = width / 2 / camera.ppt, halfHeight = height / 2 / camera.ppt;
    let count = 0, triangles = 0, top = 0.5, casting = 0, moved = this.stale;
    this.stale = false;
    this.tall.fill(0);
    if (given * CASTER_FLOATS > this.casters.length) {
      this.casters = new Float32Array(given * 2 * CASTER_FLOATS);
      moved = true;
    }
    for (let i = 0; i < given; i++) {
      const it = instances[i], m = this.models[it.model];
      if (!m || !inView(m.bounds, it, camera, halfWidth, halfHeight)) continue;
      shown[count++] = it;
      triangles += m.vertices / 3;
      const k = it.scale ?? 1;
      top = Math.max(top, it.z + m.bounds.z1 * k);
      this.tall[it.model] = Math.max(this.tall[it.model], it.z + (m.top * k) / UNITS_PER_TILE);
      if (m.casts && m.blur === undefined && casterMoved(it, casting++, this.casters)) moved = true;
    }
    this.stats.instances = count;
    this.stats.triangles = triangles;
    moved ||= casting !== this.casterCount;
    this.casterCount = casting;
    this.upload(count);

    shadowArea(camera, width, height, Math.ceil(top * 2) / 2, this.area);
    // About one and a half texels to a picture pixel, up to the largest map.
    const want = Math.max(this.area.x1 - this.area.x0, this.area.y1 - this.area.y0) * camera.ppt * density * 1.6;
    this.sizeShadows(shadowPixelsFor(want));
    moved ||= this.stale;
    this.stale = false;
    fitShadow(this.area, this.shadowPixels, this.shadowMatrix, this.fit);
    for (let i = 0; i < 16; i++) {
      if (this.shadowMatrix[i] !== this.lastMatrix[i]) moved = true;
      this.lastMatrix[i] = this.shadowMatrix[i];
    }

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    if (moved) this.drawShadows();
    else gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    this.width = width;
    this.height = height;
    this.camera = camera;

    gl.useProgram(this.programs.mesh);
    gl.uniform4f(at.camera, camera.x, camera.y, camera.ppt, camera.tilt);
    gl.uniform2f(at.screen, width, height);
    gl.uniformMatrix4fv(at.shadow, false, this.shadowMatrix);
    gl.uniform1f(at.offset, this.fit.texel * 1.5);
    gl.uniform1f(at.bias, (this.fit.texel * 0.6) / this.fit.depth);
    this.shownDay = this.shownTime = this.shownAbove = NaN;
    this.glowSet = this.blurSet = false;
    this.paint(options);
    this.finish(options);
  }

  /** A shared scene: what was painted goes into its picture, and the context back to its owner. */
  private finish(options: DrawOptions): void {
    if (!this.targets) return;
    this.targets.resolve(options.into ?? 0);
    this.targets.release();
  }

  /**
   * Draws the last `draw`'s picture again with other options: the same instances, camera and shadows. For a second picture
   * of one frame; call it after `draw`, once the first has been copied off the canvas.
   */
  repaint(options: DrawOptions = NO_OPTIONS): void {
    if (this.lost || !this.camera) return;
    if (this.targets) {
      const { gl } = this;
      this.targets.begin();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.dataTexture);
      gl.activeTexture(gl.TEXTURE0);
    }
    this.paint(options);
    this.finish(options);
  }

  private paint(options: DrawOptions): void {
    const { gl, at, width, height } = this;
    const camera = this.camera!;
    const day = options.day ?? 1;
    const above = options.above ?? -1e4;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.viewport(0, 0, this.targets?.width ?? gl.drawingBufferWidth, this.targets?.height ?? gl.drawingBufferHeight);
    const clear = options.clear;
    if (clear === undefined) gl.clearColor(0, 0, 0, 0);
    else gl.clearColor(((clear >> 16) & 255) / 255, ((clear >> 8) & 255) / 255, (clear & 255) / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.programs.mesh);
    const time = options.time ?? 0;
    if (day !== this.shownDay) gl.uniform1f(at.day, (this.shownDay = day));
    if (time !== this.shownTime) gl.uniform1f(at.time, (this.shownTime = time));
    if (above !== this.shownAbove) gl.uniform1f(at.above, (this.shownAbove = above));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowMap);
    let blurred = false, decals = false;
    for (let i = 0; i < this.models.length; i++) {
      const m = this.models[i];
      if (!this.counts[i] || !m) continue;
      if (m.blur !== undefined) {
        blurred = true;
        continue;
      }
      if (m.decal) {
        decals = true;
        continue;
      }
      // A picture of what stands has nothing to draw of a model that does not reach that high.
      if (this.tall[i] <= above) continue;
      gl.uniform1i(at.base, this.starts[i]);
      gl.bindVertexArray(m.mesh);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, m.vertices, this.counts[i]);
    }
    if (decals) this.drawDecals(above);
    if (blurred) this.drawBlurs(width, height, camera, day, above > -1e3);
    if (options.glows === false) {
      gl.bindVertexArray(null);
      return;
    }

    gl.useProgram(this.programs.glow);
    // Once a frame: a scene's two pictures have one camera, and the glows go into only one of them.
    if (!this.glowSet) {
      gl.uniform4f(at.glow_camera, camera.x, camera.y, camera.ppt, camera.tilt);
      gl.uniform2f(at.glow_screen, width, height);
      this.glowSet = true;
    }
    gl.uniform1f(at.glow_day, day);
    gl.enable(gl.BLEND);
    // Added light only, where asked: a picture laid over others then brightens them without hiding them.
    if (options.additive) gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    else gl.blendFunc(gl.ONE, gl.ONE);
    gl.depthMask(false);
    for (let i = 0; i < this.models.length; i++) {
      const m = this.models[i];
      if (!this.counts[i] || !m?.glow) continue;
      gl.uniform1i(at.glow_base, this.starts[i]);
      gl.bindVertexArray(m.glow);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, m.glows * 6, this.counts[i]);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  /** See-through ground layers, with the mesh program still bound. No depth written, so units stand over them. */
  private drawDecals(above: number): void {
    const { gl, at } = this;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    for (let i = 0; i < this.models.length; i++) {
      const m = this.models[i];
      if (!this.counts[i] || !m?.decal || this.tall[i] <= above) continue;
      gl.uniform1i(at.base, this.starts[i]);
      gl.bindVertexArray(m.mesh);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, m.vertices, this.counts[i]);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  /** Rotor discs, over the solid things: first their faint shadows on the ground, then the discs. No depth written. */
  private drawBlurs(width: number, height: number, camera: Camera, day: number, noShadows: boolean): void {
    const { gl, at } = this;
    gl.useProgram(this.programs.blur);
    if (!this.blurSet) {
      gl.uniform4f(at.blur_camera, camera.x, camera.y, camera.ppt, camera.tilt);
      gl.uniform2f(at.blur_screen, width, height);
      gl.uniform1f(at.blur_day, day);
      this.blurSet = true;
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    for (let ground = noShadows ? 0 : 1; ground >= 0; ground--) {
      gl.uniform1f(at.blur_ground, ground);
      for (let i = 0; i < this.models.length; i++) {
        const m = this.models[i];
        if (!this.counts[i] || m?.blur === undefined || (ground && !m.casts)) continue;
        gl.uniform1f(at.blur_radius, m.blur);
        gl.uniform1i(at.blur_base, this.starts[i]);
        gl.bindVertexArray(m.mesh);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, m.vertices, this.counts[i]);
      }
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  /**
   * Gives the graphics memory back; a scene with its own canvas takes it off the page, a shared one leaves the context to
   * its owner. The scene cannot be used again.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.lose);
    // What a lost context held is gone with it, and may not be named once it is back.
    if (this.host && !this.lost) this.deleteAll();
    this.lost = true;
    this.models.length = 0;
    this.free.length = 0;
    this.shown.length = 0;
    if (this.host) return;
    this.canvas.remove();
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  /** Everything of ours in a shared context; after a loss there is nothing left to delete. */
  private deleteAll(): void {
    const { gl } = this;
    if (gl.isContextLost()) return;
    for (let i = 0; i < this.models.length; i++) this.remove(i);
    for (const program of Object.values(this.programs)) gl.deleteProgram(program);
    if (this.dataTexture) gl.deleteTexture(this.dataTexture);
    gl.deleteFramebuffer(this.shadowTarget);
    if (this.shadowMap) gl.deleteTexture(this.shadowMap);
    this.targets?.dispose();
    yieldContext(this.host!);
  }
}
