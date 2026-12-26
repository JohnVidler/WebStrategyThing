/** Draws the mothership wherever it is wanted: one WebGL2 canvas, one call per frame for the hull and one for its lights. */
import { STRIDE } from './builder';
import { BEACON_STEADY, CAMERA, beaconLevel } from './flight';
import { buildMothership, type ShipModel } from './model';
import { HULL_FRAGMENT, HULL_VERTEX, LIGHT_FRAGMENT, LIGHT_VERTEX, SHADOW_FRAGMENT, SHADOW_VERTEX } from './shaders';

/** Drawn at most this many canvas pixels per CSS pixel: more costs fill rate on a big screen and shows nothing extra. */
const MAX_DENSITY = 1.5;
const SHADOW_W = 4096;
const SHADOW_H = 2048;
/** Towards the sun, on the screen: up and to the left, as the units' art is lit. */
const SUN = [-0.46, -0.6, 0.655] as const;
/** Floats per light instance: position, colour + power, radius + stretch. */
const LIGHT_FLOATS = 9;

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
}

export interface ShipLook {
  /** 1 is full daylight; the menu dims it so its text stands out. */
  readonly brightness?: number;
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
 * The mothership as a thing to put on a screen: the menu flies it behind its panels, and a cutscene can do the same with its
 * own poses. It draws on its own transparent `canvas`, which the owner places in the page (or uses as a texture), and it
 * only draws when `draw` is called: motion, timing, Reduce motion and the flicker setting are the owner's business.
 */
export class Mothership {
  /** Set once the browser has taken the graphics context away: nothing draws any more. */
  lost = false;
  onLost: (() => void) | undefined;

  private readonly hull: WebGLProgram;
  private readonly shadow: WebGLProgram;
  private readonly light: WebGLProgram;
  private readonly hullArray: WebGLVertexArrayObject;
  private readonly lightArray: WebGLVertexArrayObject;
  private readonly lightBuffer: WebGLBuffer;
  private readonly shadowTarget: WebGLFramebuffer;
  private readonly lights: Float32Array<ArrayBuffer>;
  private readonly sun = new Float32Array(3);
  private readonly shadowMatrix = new Float32Array(16);
  private readonly at: Record<string, WebGLUniformLocation | null>;
  private litFor = NaN;

  /** Makes the ship, or returns undefined where WebGL2 is missing. */
  static create(): Mothership | undefined {
    const canvas = document.createElement('canvas');
    try {
      const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' });
      return gl ? new Mothership(canvas, gl, buildMothership()) : undefined;
    } catch (err) {
      console.warn('No mothership:', err);
      return undefined;
    }
  }

  private constructor(readonly canvas: HTMLCanvasElement, private readonly gl: WebGL2RenderingContext, private readonly model: ShipModel) {
    canvas.addEventListener('webglcontextlost', () => {
      if (this.lost) return;
      this.lost = true;
      this.onLost?.();
    });
    this.hull = compile(gl, HULL_VERTEX, HULL_FRAGMENT);
    this.shadow = compile(gl, SHADOW_VERTEX, SHADOW_FRAGMENT);
    this.light = compile(gl, LIGHT_VERTEX, LIGHT_FRAGMENT);
    this.at = {
      place: gl.getUniformLocation(this.hull, 'u_place'),
      view: gl.getUniformLocation(this.hull, 'u_view'),
      dim: gl.getUniformLocation(this.hull, 'u_dim'),
      sun: gl.getUniformLocation(this.hull, 'u_sun'),
      shadow: gl.getUniformLocation(this.hull, 'u_shadow'),
      castShadow: gl.getUniformLocation(this.shadow, 'u_shadow'),
      lightPlace: gl.getUniformLocation(this.light, 'u_place'),
      lightView: gl.getUniformLocation(this.light, 'u_view'),
    };

    this.hullArray = gl.createVertexArray();
    gl.bindVertexArray(this.hullArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, model.vertices, gl.STATIC_DRAW);
    const attributes: [number, number, boolean, number][] = [[3, gl.FLOAT, false, 0], [4, gl.BYTE, true, 12], [4, gl.BYTE, true, 16], [4, gl.UNSIGNED_BYTE, true, 20], [1, gl.FLOAT, false, 24], [2, gl.FLOAT, false, 28]];
    attributes.forEach(([size, type, norm, offset], i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, type, norm, STRIDE, offset);
    });

    const { glows, beacons } = model;
    this.lights = new Float32Array((glows.length + beacons.length) * LIGHT_FLOATS);
    const put = (i: number, at: readonly number[], colour: number, power: number, radius: number, stretch: number): void => {
      this.lights.set([at[0], at[1], at[2], ((colour >> 16) & 255) / 255, ((colour >> 8) & 255) / 255, (colour & 255) / 255, power, radius, stretch], i * LIGHT_FLOATS);
    };
    glows.forEach((g, i) => put(i, g.at, g.colour, g.power, g.radius, g.stretch ?? 1));
    beacons.forEach((b, i) => put(glows.length + i, b.at, b.colour, 0, 120, 1));
    this.lightArray = gl.createVertexArray();
    gl.bindVertexArray(this.lightArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.lightBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lightBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.lights, gl.DYNAMIC_DRAW);
    for (const [i, size, offset] of [[1, 3, 0], [2, 4, 12], [3, 2, 28]]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, LIGHT_FLOATS * 4, offset);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.bindVertexArray(null);

    const map = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, map);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT16, SHADOW_W, SHADOW_H);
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
  }

  /** Turns the sun into ship space for this heading and draws what it cannot reach. */
  private lightFor(heading: number): void {
    if (heading === this.litFor) return;
    this.litFor = heading;
    const c = Math.cos(heading), s = Math.sin(heading);
    const len = Math.hypot(...SUN);
    const x = (SUN[0] * c + SUN[1] * s) / len, y = (-SUN[0] * s + SUN[1] * c) / len, z = SUN[2] / len;
    this.sun.set([x, y, z]);
    // The shadow map's axes: along the ship as seen from the sun, and across it.
    const ul = Math.hypot(1 - x * x, x * y, x * z);
    const u = [(1 - x * x) / ul, (-x * y) / ul, (-x * z) / ul];
    const v = [y * u[2] - z * u[1], z * u[0] - x * u[2], x * u[1] - y * u[0]];
    const [ex, ey, ez] = [3300, 1000, 2600];
    this.shadowMatrix.set([u[0] / ex, v[0] / ey, -x / ez, 0, u[1] / ex, v[1] / ey, -y / ez, 0, u[2] / ex, v[2] / ey, -z / ez, 0, 0, 0, 0, 1]);
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget);
    gl.viewport(0, 0, SHADOW_W, SHADOW_H);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.shadow);
    gl.uniformMatrix4fv(this.at.castShadow, false, this.shadowMatrix);
    gl.bindVertexArray(this.hullArray);
    gl.drawArrays(gl.TRIANGLES, 0, this.model.count);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Draws one frame for a canvas shown at `width` x `height` CSS px. */
  draw(width: number, height: number, pose: ShipPose, look: ShipLook = {}): void {
    if (this.lost) return;
    const { gl, canvas } = this;
    const density = Math.min(MAX_DENSITY, window.devicePixelRatio || 1);
    const cw = Math.round(width * density), ch = Math.round(height * density);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    const { x, y, heading, scale } = pose;
    const { brightness = 1, engines = 1, beacons: time = 'steady' } = look;
    this.lightFor(heading);
    const c = Math.cos(heading), s = Math.sin(heading);
    const camera = (pose.camera ?? CAMERA) * scale;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.hull);
    gl.uniform4f(this.at.place, x, y, c, s);
    gl.uniform4f(this.at.view, width, height, scale, camera);
    gl.uniform1f(this.at.dim, brightness);
    gl.uniform3fv(this.at.sun, this.sun);
    gl.uniformMatrix4fv(this.at.shadow, false, this.shadowMatrix);
    gl.bindVertexArray(this.hullArray);
    gl.drawArrays(gl.TRIANGLES, 0, this.model.count);

    const { beacons, glows } = this.model;
    for (let i = 0; i < glows.length; i++) this.lights[i * LIGHT_FLOATS + 6] = glows[i].power * (glows[i].stretch ? engines : 1);
    for (let i = 0; i < beacons.length; i++) {
      this.lights[(glows.length + i) * LIGHT_FLOATS + 6] = time === 'steady' ? BEACON_STEADY : time === 'off' ? 0 : beaconLevel(time, beacons[i].delay) * 1.6;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lightBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.lights);
    gl.useProgram(this.light);
    gl.uniform4f(this.at.lightPlace, x, y, c, s);
    gl.uniform4f(this.at.lightView, width, height, scale, camera);
    gl.bindVertexArray(this.lightArray);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.depthMask(false);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, glows.length + beacons.length);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }
  /** Gives the graphics memory back and takes the canvas off the page. The ship cannot be drawn again. */
  dispose(): void {
    this.lost = true;
    this.canvas.remove();
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
