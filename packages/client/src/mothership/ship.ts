/** Draws the mothership, or another model made the same way, wherever it is wanted: on a WebGL2 canvas of its own or into a texture of a shared context, two calls per frame for each hull (the hull and its lights). */
import { SharedTargets, yieldContext, type GlHost } from '../gfx/shared';
import { STRIDE } from './builder';
import { BEACON_STEADY, CAMERA, WELD_STEADY, beaconLevel, weldLevel } from './flight';
import { buildFighter } from './fighter';
import { POD_BAYS, POD_BERTH, buildMothership, type ShipModel } from './model';
import type { Part } from './patrol';
import { buildDropPod } from './pod';
import { SPIN_STILL, buildSpinner } from './spinner';
import { HULL_FRAGMENT, HULL_VERTEX, LIGHT_FRAGMENT, LIGHT_VERTEX, MOST_CRAFT, SHADOW_FRAGMENT, SHADOW_VERTEX } from './shaders';

/** Drawn at most this many canvas pixels per CSS pixel: more costs fill rate on a big screen and shows nothing extra. */
const MAX_DENSITY = 1.5;
/** Canvas pixels per CSS pixel. */
export const drawDensity = (): number => Math.min(MAX_DENSITY, window.devicePixelRatio || 1);
/** Towards the sun, on the screen: up and to the left, as the units' art is lit. */
const SUN = [-0.46, -0.6, 0.655] as const;
/** Floats per light instance: position, colour + power, radius + stretch + direction + kind. */
const LIGHT_FLOATS = 11;

/** Where the ship is. Its ends and landmarks, in ship pixels along its length, are in `model.ts` (`SHIP_BOW`, `SHIP_PARTS`...). */
export interface ShipPose {
  /** The ship's middle, CSS px from the middle of the canvas (y points down). */
  readonly x: number;
  readonly y: number;
  /** Where the bow points: 0 is to the right, positive turns clockwise. A new heading redraws the shadows, so a turning ship costs a little more per frame. */
  readonly heading: number;
  /** CSS px per ship pixel. */
  readonly scale: number;
  /** Height of the camera above the middle of the ship, in ship pixels: lower means more perspective. */
  readonly camera?: number;
  /** Roll about its long axis, radians: positive leans its top up the screen and shows its near side. Redraws the shadows, as a heading does. */
  readonly roll?: number;
}

/** A small craft flying by the ship, in the ship's own space: ship pixels from its middle, `z` up towards the camera (below the camera; as far down as you like). */
export interface Craft {
  readonly kind: 'fighter' | 'pod' | 'wreck';
  /** Which pod it is, where the view has a model for each number; the plain one of its kind when left out. */
  readonly number?: number;
  /** How bright its beacons are, 1 when left out: 0 while it is clamped to the ship. */
  readonly lamps?: number;
  /** 0..1: how far it has got out of the ship's shadow; 0 when left out. */
  readonly clear?: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Course relative to the ship's, radians. */
  readonly heading: number;
  /** Bank, radians. */
  readonly roll: number;
  /** Times the ship's own brightness. */
  readonly brightness: number;
  /** Its main engines, 0 to 1; as the ship's when left out. */
  readonly engines?: number;
  /** Each group of its manoeuvring jets (`Jet` in `pod.ts`), 0 to 1; off when left out. */
  readonly jets?: readonly number[];
}

/** What the sun's shadow picture has to cover (half its length, half its width and depth, ship px), and its size in pixels. */
interface ShadowBox {
  readonly reach: readonly [number, number, number];
  readonly pixels: readonly [number, number];
  /** Paint years of grime, scorch marks and odd plates on it. */
  readonly worn?: boolean;
}

/** A model on the graphics card. */
interface Loaded {
  readonly model: ShipModel;
  readonly hull: WebGLVertexArrayObject;
  readonly lit: WebGLVertexArrayObject;
  readonly buffer: WebGLBuffer;
  readonly lights: Float32Array<ArrayBuffer>;
}

/** The models of the small craft, by kind, and by kind and number for those that are numbered. */
type CraftModels = Partial<Record<string, () => ShipModel>>;
const modelName = ({ kind, number }: Craft): string => `${kind}${number ?? ''}`;

const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

export interface ShipLook {
  /** 1 is full daylight; the menu dims it so its text stands out. */
  readonly brightness?: number;
  /** False leaves the ship itself out and only draws the craft. */
  readonly ship?: boolean;
  /** How far the spin habitat has turned, radians; a resting angle when left out. It casts no shadow. */
  readonly spin?: number;
  /** Exhaust from the main engines: 0 is off, 1 is cruising. */
  readonly engines?: number;
  /** Seconds into the beacons' flashing, or a fixed state. Pass `'steady'` (the default) unless `flickerAllowed()`. */
  readonly beacons?: number | 'steady' | 'off';
}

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
    throw new Error(`mothership shader: ${gl.getProgramInfoLog(program)} ${shaders.map((s) => gl.getShaderInfoLog(s)).join(' ')}`);
  }
  return program;
}

/**
 * A model as a thing to put on a screen: the menu flies the mothership behind its panels, a match brings down a drop pod, and
 * a cutscene can do the same with its own poses. It draws on its own transparent `canvas`, which the owner places in the page,
 * or, given a `GlHost`, into a texture (`picture`) of the host's context. It only draws when `draw` is called: motion, timing, Reduce motion and the flicker setting are
 * the owner's business. Make one with `Mothership.create()` or `createDropPod()`.
 */
export class ShipView {
  /** Set once the browser has taken the graphics context away: nothing draws any more. */
  lost = false;
  onLost: (() => void) | undefined;

  private readonly hull: WebGLProgram;
  private readonly shadow: WebGLProgram;
  private readonly light: WebGLProgram;
  private readonly ship: Loaded;
  private readonly craft: Partial<Record<string, Loaded>> = {};
  private readonly shadowTarget: WebGLFramebuffer;
  private readonly sun = new Float32Array(3);
  private readonly shadowMatrix = new Float32Array(16);
  private readonly craftMatrix = new Float32Array(IDENTITY);
  private readonly spinMatrix = new Float32Array(IDENTITY);
  /** The part of the model that turns about its long axis, if it has one. */
  private readonly spinner?: Loaded;
  private readonly overs = new Float32Array(MOST_CRAFT * 4);
  private readonly at: Record<string, WebGLUniformLocation | null>;
  private litFor = NaN;
  private litRoll = NaN;
  /** The picture in a shared context; none with a canvas of its own. */
  private readonly targets?: SharedTargets;
  /** What is drawn into: null for the canvas. */
  private framebuffer: WebGLFramebuffer | null = null;
  private readonly shadowMap: WebGLTexture;
  private readonly arrays: WebGLVertexArrayObject[] = [];
  private readonly buffers: WebGLBuffer[] = [];

  /**
   * Makes a view of a model, and of the small craft that may fly by it; undefined where WebGL2 is missing. With `host` it
   * draws in that context instead of on a canvas of its own.
   */
  static open(model: () => ShipModel, box: ShadowBox, craft: CraftModels = {}, host?: GlHost, spinner?: () => ShipModel): ShipView | undefined {
    try {
      if (host) {
        if (host.gl.isContextLost()) return undefined;
        return new ShipView(host.gl.canvas as HTMLCanvasElement, host.gl, box, model(), craft, host, spinner);
      }
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' });
      return gl ? new ShipView(canvas, gl, box, model(), craft, undefined, spinner) : undefined;
    } catch (err) {
      console.warn('No ship:', err);
      host?.resetState();
      return undefined;
    }
  }

  private readonly lose = (): void => {
    if (this.lost) return;
    this.lost = true;
    this.onLost?.();
  };

  private constructor(readonly canvas: HTMLCanvasElement, private readonly gl: WebGL2RenderingContext, private readonly box: ShadowBox, model: ShipModel, craft: CraftModels, private readonly host?: GlHost, spinner?: () => ShipModel) {
    canvas.addEventListener('webglcontextlost', this.lose);
    if (host) {
      this.targets = new SharedTargets(host, 1);
      this.targets.begin();
    }
    this.hull = compile(gl, HULL_VERTEX, HULL_FRAGMENT);
    this.shadow = compile(gl, SHADOW_VERTEX, SHADOW_FRAGMENT);
    this.light = compile(gl, LIGHT_VERTEX, LIGHT_FRAGMENT);
    this.at = { castShadow: gl.getUniformLocation(this.shadow, 'u_shadow') };
    for (const name of ['place', 'view', 'roll', 'craft', 'dim', 'sun', 'shadow', 'overs', 'over', 'worn', 'berth', 'clear', 'spun', 'burn', 'hurt']) this.at[name] = gl.getUniformLocation(this.hull, `u_${name}`);
    for (const name of ['place', 'view', 'roll', 'craft', 'time']) this.at[`light_${name}`] = gl.getUniformLocation(this.light, `u_${name}`);
    this.ship = this.load(model);
    if (spinner) this.spinner = this.load(spinner());
    for (const [name, build] of Object.entries(craft)) if (build) this.craft[name] = this.load(build());

    const map = (this.shadowMap = gl.createTexture());
    gl.bindTexture(gl.TEXTURE_2D, map);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT16, box.pixels[0], box.pixels[1]);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    this.shadowTarget = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, map, 0);
    gl.drawBuffers([gl.NONE]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.enable(gl.DEPTH_TEST);
    this.targets?.release();
  }

  /** In a shared context: the texture, once something has been drawn. It is replaced when the size changes. */
  get picture(): WebGLTexture | undefined {
    return this.targets?.textures[0];
  }

  get pictureWidth(): number {
    return this.targets?.width ?? 0;
  }

  get pictureHeight(): number {
    return this.targets?.height ?? 0;
  }

  private load(model: ShipModel): Loaded {
    const { gl } = this;
    const hull = gl.createVertexArray();
    gl.bindVertexArray(hull);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer());
    gl.bufferData(gl.ARRAY_BUFFER, model.vertices, gl.STATIC_DRAW);
    const attributes: [number, number, boolean, number][] = [[3, gl.FLOAT, false, 0], [4, gl.BYTE, true, 12], [4, gl.BYTE, true, 16], [4, gl.UNSIGNED_BYTE, true, 20], [1, gl.FLOAT, false, 24], [2, gl.FLOAT, false, 28]];
    attributes.forEach(([size, type, norm, offset], i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, type, norm, STRIDE, offset);
    });

    const { glows, beacons } = model;
    const lights = new Float32Array((glows.length + beacons.length) * LIGHT_FLOATS);
    const put = (i: number, at: readonly number[], colour: number, power: number, radius: number, stretch: number, turn: number, kind = 0): void => {
      lights.set([at[0], at[1], at[2], ((colour >> 16) & 255) / 255, ((colour >> 8) & 255) / 255, (colour & 255) / 255, power, radius, stretch, turn, kind], i * LIGHT_FLOATS);
    };
    glows.forEach((g, i) => put(i, g.at, g.colour, g.power, g.radius, g.stretch ?? 1, g.turn ?? 0, g.drive ? 1 : g.down ? 2 : 0));
    beacons.forEach((b, i) => put(glows.length + i, b.at, b.colour, 0, b.radius ?? 120, 1, 0));
    const lit = gl.createVertexArray();
    gl.bindVertexArray(lit);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const buffer = this.buffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, lights, gl.DYNAMIC_DRAW);
    for (const [i, size, offset] of [[1, 3, 0], [2, 4, 12], [3, 4, 28]]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, LIGHT_FLOATS * 4, offset);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.bindVertexArray(null);
    this.arrays.push(hull, lit);
    return { model, hull, lit, buffer, lights };
  }

  private buffer(): WebGLBuffer {
    const made = this.gl.createBuffer();
    this.buffers.push(made);
    return made;
  }

  /** Turns the sun into ship space for this heading and roll and draws what it cannot reach. */
  private lightFor(heading: number, roll: number): void {
    if (heading === this.litFor && roll === this.litRoll) return;
    this.litFor = heading;
    this.litRoll = roll;
    const c = Math.cos(heading), s = Math.sin(heading), rc = Math.cos(roll), rs = Math.sin(roll);
    const len = Math.hypot(...SUN);
    const x = (SUN[0] * c + SUN[1] * s) / len, across = (-SUN[0] * s + SUN[1] * c) / len, up = SUN[2] / len;
    const y = across * rc + up * rs, z = up * rc - across * rs;
    this.sun.set([x, y, z]);
    // The shadow map's axes: along the ship as seen from the sun, and across it.
    const ul = Math.hypot(1 - x * x, x * y, x * z);
    const u = [(1 - x * x) / ul, (-x * y) / ul, (-x * z) / ul];
    const v = [y * u[2] - z * u[1], z * u[0] - x * u[2], x * u[1] - y * u[0]];
    const [ex, ey, ez] = this.box.reach;
    this.shadowMatrix.set([u[0] / ex, v[0] / ey, -x / ez, 0, u[1] / ex, v[1] / ey, -y / ez, 0, u[2] / ex, v[2] / ey, -z / ez, 0, 0, 0, 0, 1]);
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget);
    gl.viewport(0, 0, this.box.pixels[0], this.box.pixels[1]);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.shadow);
    gl.uniformMatrix4fv(this.at.castShadow, false, this.shadowMatrix);
    gl.bindVertexArray(this.ship.hull);
    gl.drawArrays(gl.TRIANGLES, 0, this.ship.model.count);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
  }

  /** Sets how bright each light burns this frame. */
  private setLights(of: Loaded, engines: number, time: number | 'steady' | 'off', jets?: readonly number[], lamps = 1): void {
    const { gl } = this;
    const { beacons, glows } = of.model;
    for (let i = 0; i < glows.length; i++) {
      const { power, engine, jet, weld } = glows[i];
      // A welder's flicker; an engine that has it is misfiring.
      const flicker = weld === undefined ? 1 : time === 'steady' ? WELD_STEADY : time === 'off' ? 0 : weldLevel(time, weld);
      of.lights[i * LIGHT_FLOATS + 6] = power * (jet !== undefined ? jets?.[jet] ?? 0 : engine ? engines * flicker : flicker);
    }
    for (let i = 0; i < beacons.length; i++) {
      of.lights[(glows.length + i) * LIGHT_FLOATS + 6] = time === 'steady' ? BEACON_STEADY : time === 'off' ? 0 : beaconLevel(time, beacons[i].delay) * 1.6;
      of.lights[(glows.length + i) * LIGHT_FLOATS + 6] *= lamps;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, of.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, of.lights);
  }

  /** A craft's own space to the ship's: bank, then course, then place. */
  private matrixOf({ x, y, z, heading, roll }: Craft): Float32Array<ArrayBuffer> {
    const c = Math.cos(heading), s = Math.sin(heading), rc = Math.cos(roll), rs = Math.sin(roll);
    const m = this.craftMatrix;
    m[0] = c; m[1] = s;
    m[4] = -s * rc; m[5] = c * rc; m[6] = rs;
    m[8] = s * rs; m[9] = -c * rs; m[10] = rc;
    m[12] = x; m[13] = y; m[14] = z;
    return m;
  }

  /** Draws one frame for a canvas shown at `width` x `height` CSS px. `craft` are the small ones flying by, if this view has any. With `part`, the view's own canvas is only that square of the picture, and its owner has to put it there. */
  draw(width: number, height: number, pose: ShipPose, look: ShipLook = {}, craft: readonly Craft[] = [], part?: Part): void {
    if (this.lost) return;
    const { gl, canvas, at } = this;
    const density = drawDensity();
    const cw = Math.round(width * density), ch = Math.round(height * density);
    if (this.targets) {
      // Another renderer's context: its state is whatever it last left.
      this.targets.begin();
      this.framebuffer = this.targets.framebuffer(cw, ch);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      gl.bindTexture(gl.TEXTURE_2D, this.shadowMap);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    } else if (canvas.width !== (part?.size ?? cw) || canvas.height !== (part?.size ?? ch)) {
      canvas.width = part?.size ?? cw;
      canvas.height = part?.size ?? ch;
    }
    const { x, y, heading, scale, roll = 0 } = pose;
    const { brightness = 1, engines = 1, beacons = 'steady', ship = true, spin = SPIN_STILL } = look;
    const turning = ship ? this.spinner : undefined;
    if (turning) {
      const m = this.spinMatrix, sc = Math.cos(spin), ss = Math.sin(spin);
      m[5] = sc; m[6] = ss; m[9] = -ss; m[10] = sc;
    }
    this.lightFor(heading, roll);
    const c = Math.cos(heading), s = Math.sin(heading);
    const camera = (pose.camera ?? CAMERA) * scale;
    // The whole picture is laid out round the part that is kept; GL counts rows from the bottom.
    if (part) gl.viewport(-part.left, part.top + part.size - ch, cw, ch);
    else gl.viewport(0, 0, this.targets ? cw : gl.drawingBufferWidth, this.targets ? ch : gl.drawingBufferHeight);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.hull);
    gl.uniform4f(at.place, x, y, c, s);
    gl.uniform4f(at.view, width, height, scale, camera);
    gl.uniform2f(at.roll, Math.cos(roll), Math.sin(roll));
    gl.uniform1f(at.dim, brightness);
    gl.uniform3fv(at.sun, this.sun);
    gl.uniformMatrix4fv(at.shadow, false, this.shadowMatrix);
    gl.uniformMatrix4fv(at.craft, false, IDENTITY);
    gl.uniform1f(at.worn, this.box.worn ? 1 : 0);
    gl.uniform1f(at.berth, 0);
    gl.uniform1f(at.clear, 0);
    gl.uniform1f(at.spun, 0);
    gl.uniform1f(at.hurt, 0);
    gl.uniform1f(at.burn, engines * brightness);
    let overs = 0;
    for (const o of craft) {
      if (o.kind !== 'fighter' || overs === MOST_CRAFT) continue;
      this.overs[overs * 4] = o.x;
      this.overs[overs * 4 + 1] = o.y;
      this.overs[overs * 4 + 2] = o.z;
      this.overs[overs++ * 4 + 3] = o.heading;
    }
    gl.uniform1i(at.overs, overs);
    if (overs) gl.uniform4fv(at.over, this.overs);
    gl.bindVertexArray(this.ship.hull);
    if (ship) gl.drawArrays(gl.TRIANGLES, 0, this.ship.model.count);
    if (turning) {
      gl.bindVertexArray(turning.hull);
      gl.uniformMatrix4fv(at.craft, false, this.spinMatrix);
      gl.uniform1f(at.spun, 1);
      gl.drawArrays(gl.TRIANGLES, 0, turning.model.count);
      gl.uniform1f(at.spun, 0);
    }
    gl.uniform1i(at.overs, 0);
    gl.uniform1f(at.worn, 0);
    gl.uniform1f(at.burn, 0);
    for (const one of craft) {
      const of = this.craft[modelName(one)];
      if (!of) continue;
      gl.bindVertexArray(of.hull);
      gl.uniform1f(at.dim, brightness * one.brightness);
      gl.uniform1f(at.berth, of.model.berth ?? 0);
      gl.uniform1f(at.clear, one.clear ?? 0);
      // A damaged pod is grimy and scorched.
      gl.uniform1f(at.worn, one.kind === 'wreck' ? 1 : 0);
      gl.uniform1f(at.hurt, one.kind === 'wreck' ? 1 : 0);
      gl.uniformMatrix4fv(at.craft, false, this.matrixOf(one));
      gl.drawArrays(gl.TRIANGLES, 0, of.model.count);
    }

    this.setLights(this.ship, engines, beacons);
    gl.useProgram(this.light);
    gl.uniform4f(at.light_place, x, y, c, s);
    gl.uniform4f(at.light_view, width, height, scale, camera);
    gl.uniform2f(at.light_roll, Math.cos(roll), Math.sin(roll));
    gl.uniformMatrix4fv(at.light_craft, false, IDENTITY);
    // The plumes flow only where things may move.
    gl.uniform1f(at.light_time, typeof beacons === 'number' ? beacons % 3600 : 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.depthMask(false);
    const lit = (of: Loaded): void => gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, of.model.glows.length + of.model.beacons.length);
    gl.bindVertexArray(this.ship.lit);
    if (ship) lit(this.ship);
    if (turning) {
      this.setLights(turning, engines, beacons);
      gl.bindVertexArray(turning.lit);
      gl.uniformMatrix4fv(at.light_craft, false, this.spinMatrix);
      lit(turning);
    }
    for (const one of craft) {
      const of = this.craft[modelName(one)];
      if (!of) continue;
      this.setLights(of, one.engines ?? engines, beacons, one.jets, one.lamps);
      gl.bindVertexArray(of.lit);
      gl.uniformMatrix4fv(at.light_craft, false, this.matrixOf(one));
      lit(of);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    this.targets?.resolve(0);
    this.targets?.release();
  }

  /** Gives the graphics memory back and takes the canvas off the page (a shared context is left to its owner). It cannot be drawn again. */
  dispose(): void {
    // What a lost context held is gone with it, and may not be named once it is back.
    const gone = this.lost;
    this.lost = true;
    this.canvas.removeEventListener('webglcontextlost', this.lose);
    if (this.host) {
      const { gl } = this;
      if (gone || gl.isContextLost()) return;
      for (const a of this.arrays) gl.deleteVertexArray(a);
      for (const b of this.buffers) gl.deleteBuffer(b);
      for (const p of [this.hull, this.shadow, this.light]) gl.deleteProgram(p);
      gl.deleteFramebuffer(this.shadowTarget);
      gl.deleteTexture(this.shadowMap);
      this.targets!.dispose();
      yieldContext(this.host);
      return;
    }
    this.canvas.remove();
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/** The mothership, with its fighters and pods to fly by it. */
export type Mothership = ShipView;
export const Mothership = {
  create: (): ShipView | undefined => {
    const craft: CraftModels = { fighter: buildFighter };
    // Only the pods of the empty cradles ever fly, each with its own number, sound or damaged.
    for (const { number } of POD_BAYS) {
      for (const damaged of [false, true]) craft[`${damaged ? 'wreck' : 'pod'}${number}`] = () => ({ ...buildDropPod({ flames: true, damaged, number }), berth: POD_BERTH });
    }
    return ShipView.open(buildMothership, { reach: [3300, 1000, 2600], pixels: [4096, 2048], worn: true }, craft, undefined, buildSpinner);
  },
};

/** One drop pod, `POD_LEN` ship pixels long; with `host`, drawn in its context. */
export const createDropPod = (host?: GlHost): ShipView | undefined => ShipView.open(buildDropPod, { reach: [200, 170, 300], pixels: [1024, 1024] }, {}, host);
