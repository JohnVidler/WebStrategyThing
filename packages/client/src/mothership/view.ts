/**
 * The mothership over the menu's planet: one WebGL2 canvas between the scrolling ground and the scanlines. The mesh is
 * built once and drawn with a single call per frame (plus one for the lights); the sun's shadows are drawn once per
 * crossing, since ship and sun do not turn against each other within one. Frames are only drawn while the ship is in
 * view: nothing runs between crossings, while the menu or the tab is hidden, or under Reduce motion (a still picture).
 * Without WebGL2 there is simply no ship.
 */
import { flickerAllowed, onReduceMotionChange, reduceMotion } from '../settings';
import { STRIDE } from './builder';
import { BEACON_STEADY, CAMERA, CLEAR_S, SHIP_SPEED, beaconLevel, choosePass, passSpan, placeShip, shipScale, type Pass } from './flight';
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
/** The menu opens with the bow this far (px) into the picture, so the ship is not a long wait away. */
const OPENING_LEAD = 560;
/** Points of a crossing the dev button steps through (0 = bow about to enter, 1 = stern gone). */
const DEV_STOPS = [0.27, 0.5, 0.76, 0.05] as const;

export interface MothershipHooks {
  /** A crossing begins, heading this way (radians on the screen): the planet should slide the other way until `onClear`. */
  onPass(heading: number): void;
  onClear(): void;
}

export interface Mothership {
  /** Call after the menu was hidden or shown. */
  wake(): void;
  /** Dev only: jump to the next stop along a crossing. */
  step(): void;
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

/** Draws the ship; knows nothing about when. */
class Painter {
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

  constructor(private readonly gl: WebGL2RenderingContext, private readonly model: ShipModel) {
    this.hull = compile(gl, HULL_VERTEX, HULL_FRAGMENT);
    this.shadow = compile(gl, SHADOW_VERTEX, SHADOW_FRAGMENT);
    this.light = compile(gl, LIGHT_VERTEX, LIGHT_FRAGMENT);
    this.at = {
      place: gl.getUniformLocation(this.hull, 'u_place'),
      view: gl.getUniformLocation(this.hull, 'u_view'),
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

  /** `width` and `height` are in CSS px; `t` is seconds, or undefined for steady beacons. */
  draw(width: number, height: number, pass: Pass, along: number, t: number | undefined): void {
    const { gl } = this;
    this.lightFor(pass.heading);
    const { x, y } = placeShip(pass, along, height);
    const c = Math.cos(pass.heading), s = Math.sin(pass.heading);
    const scale = shipScale(width, height);
    const camera = CAMERA * scale;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.hull);
    gl.uniform4f(this.at.place, x, y, c, s);
    gl.uniform4f(this.at.view, width, height, scale, camera);
    gl.uniform3fv(this.at.sun, this.sun);
    gl.uniformMatrix4fv(this.at.shadow, false, this.shadowMatrix);
    gl.bindVertexArray(this.hullArray);
    gl.drawArrays(gl.TRIANGLES, 0, this.model.count);

    const { beacons, glows } = this.model;
    for (let i = 0; i < beacons.length; i++) {
      this.lights[(glows.length + i) * LIGHT_FLOATS + 6] = t === undefined ? BEACON_STEADY : beaconLevel(t, beacons[i].delay) * 1.6;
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
}

/** Puts the ship in `host` (`#menu-bg`), just in front of `ground`. Returns undefined where WebGL2 is missing. */
export function startMothership(host: HTMLElement, ground: HTMLElement, hooks: MothershipHooks): Mothership | undefined {
  const canvas = document.createElement('canvas');
  canvas.className = 'menu-bg-ship';
  canvas.hidden = true;
  let painter: Painter;
  try {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' });
    if (!gl) return undefined;
    painter = new Painter(gl, buildMothership());
  } catch (err) {
    console.warn('No mothership on the menu:', err);
    return undefined;
  }
  ground.after(canvas);

  let pass: Pass | undefined;
  let along = 0;
  let clock = 0;
  let last = 0;
  let frame: number | undefined;
  let wait: number | undefined;
  let stop = 0;
  let lost = false;
  const awake = (): boolean => !lost && !host.hidden && !document.hidden;

  const paint = (still: boolean): void => {
    if (!pass) return;
    const w = window.innerWidth, h = window.innerHeight;
    const density = Math.min(MAX_DENSITY, window.devicePixelRatio || 1);
    const cw = Math.round(w * density), ch = Math.round(h * density);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    painter.draw(w, h, pass, along, still || !flickerAllowed() ? undefined : clock);
  };
  const tick = (now: number): void => {
    frame = undefined;
    if (!pass || !awake() || reduceMotion()) return; // wake() carries on from here
    const dt = Math.min(0.1, (now - last) / 1000); // a stalled tab does not make the ship leap
    last = now;
    clock += dt;
    along += SHIP_SPEED * dt;
    if (along > passSpan(pass, window.innerWidth, window.innerHeight).to) {
      pass = undefined;
      canvas.hidden = true;
      hooks.onClear();
      wake();
      return;
    }
    paint(false);
    frame = requestAnimationFrame(tick);
  };
  const begin = (lead: number): void => {
    window.clearTimeout(wait);
    wait = undefined;
    pass = choosePass(Math.random(), Math.random());
    along = passSpan(pass, window.innerWidth, window.innerHeight).from + lead;
    canvas.hidden = false;
    hooks.onPass(pass.heading);
  };
  const wake = (): void => {
    if (!awake()) return;
    if (reduceMotion()) {
      // A still picture: the ship parked with its pods in view, beacons steady.
      window.clearTimeout(wait);
      wait = undefined;
      pass ??= choosePass(0.2, 0.7);
      along = 0;
      canvas.hidden = false;
      paint(true);
      return;
    }
    if (pass) {
      if (frame === undefined) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    } else if (wait === undefined) {
      wait = window.setTimeout(() => {
        wait = undefined;
        if (!awake() || reduceMotion()) return;
        begin(0);
        wake();
      }, (CLEAR_S[0] + Math.random() * (CLEAR_S[1] - CLEAR_S[0])) * 1000);
    }
  };
  canvas.addEventListener('webglcontextlost', () => {
    lost = true;
    canvas.hidden = true;
    if (pass) hooks.onClear();
    pass = undefined;
  });
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('resize', () => {
    if (reduceMotion()) wake();
  });
  onReduceMotionChange(wake);
  if (!reduceMotion()) begin(OPENING_LEAD);
  wake();
  return {
    wake,
    step() {
      if (reduceMotion() || lost) return;
      if (!pass) begin(0);
      const { from, to } = passSpan(pass!, window.innerWidth, window.innerHeight);
      along = from + (to - from) * DEV_STOPS[stop++ % DEV_STOPS.length];
      wake();
    },
  };
}
