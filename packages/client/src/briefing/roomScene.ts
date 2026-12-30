/**
 * A briefing room in the mothership, drawn live behind the interface. The room itself is a picture printed beforehand
 * (`tools/briefing/`); what changes is added here, frame by frame: the view out of the windows (the real ship and its pods,
 * `../mothership/outside.ts`), the light that comes in with it, and in the turning habitat ring the sunlight itself, which
 * is cast through the windows against the same shapes the picture was printed from. Nothing here knows about the interface.
 */
import cameras from './cameras.json';
import common from './rooms/common.glsl?raw';
import ringShape from './rooms/ring.glsl?raw';
import { flickerAllowed } from '../settings';
import type { Point } from '../mothership/builder';
import { CABIN, POD_BERTH, buildMothership } from '../mothership/model';
import { FAR, NEAR, OutsideView, compile, cross, unit, type Eye, type Flood } from '../mothership/outside';
import { BAY_CABIN, BAY_CRADLE, METRES, RING } from '../mothership/plan';
import { buildDropPod } from '../mothership/pod';
import { POD_FLIGHT_S, ease, podAt, puff, pushed } from '../mothership/podFlight';
import type { Craft } from '../mothership/ship';
import { buildSpinner } from '../mothership/spinner';

export type RoomName = keyof typeof cameras;
export const ROOMS = Object.keys(cameras) as RoomName[];

/** Seconds for the ring to go round in a briefing. On the menu, from far off, it takes 18; from inside that would make players queasy. */
export const RING_TURN_S = 240;
/** The angle a still picture shows: the planet in the windows and the sun on the floor. */
export const RING_STILL = 3.6;
const RING_RADIUS_M = 38;
/** Towards the sun from the ring: a little astern, so it comes in at the windows, and high, so it is only there for part of a turn. */
const RING_SUN = unit([-0.62, 0.35, 0.7]);
const BAY_SUN = unit([-0.45, -0.35, 0.82]);

/** The outer pod's round in the bay: in its cradle, out, away, back. */
const DOCKED_S = 16;
const AWAY_S = 10;
export const BAY_ROUND_S = DOCKED_S + POD_FLIGHT_S + AWAY_S + POD_FLIGHT_S + DOCKED_S;

/**
 * A pod `t` seconds after it left the bay's outer cradle, on its way down to the planet. It lets go as on the menu (`podAt`), but
 * keeps to the line of sight from the cabin through the top of the empty cradle, so it is seen falling away, smaller and smaller against
 * the planet with its engines burning in the clear below it, until it sinks out of sight at the bottom of the opening. Coming home is the same flight backwards, up from below.
 */
export function bayFlight(t: number): Craft {
  const craft = podAt(BAY_CRADLE, t), { at, side } = BAY_CRADLE, down = ease((t - FALL_S) / 2.5), far = ease((POD_FLIGHT_S - t) / 3);
  const push = Math.max(puff(t, SLIDE_S, 1), puff(t, SLIDE_S + 1.2, 0.7), puff(t, SLIDE_S + 2.2, 0.6));
  return {
    ...craft,
    x: at[0] - pushed(t - SLIDE_S, 7, 2),
    y: at[1] + side * pushed(t - SLIDE_S, 245, 3),
    z: at[2] - pushed(t, 46, 0.8) + pushed(t - SLIDE_S - 0.2, 30, 1.5) - pushed(t - FALL_S, 158, 3) - pushed(t - SINK_S, 120, 8),
    heading: side * 0.4 * ease((t - FALL_S) / 10),
    roll: -side * 0.22 * down,
    brightness: craft.brightness * (1 + 0.35 * down) * far, // out in the sunlight
    lamps: (craft.lamps ?? 1) * far,
    engines: ease((t - FALL_S - 0.8) / 1.5) * far,
    jets: [craft.jets?.[0] ?? 0, side > 0 ? push : 0, side > 0 ? 0 : push],
  };
}
/** Seconds after it let go: the jets start to slide it out from under the ship, it starts down in earnest, and it sinks towards the bottom of the opening. */
const SLIDE_S = 2;
const FALL_S = 3.5;
const SINK_S = 13;

/** The pod seen coming and going from the bay, `seconds` into the briefing; none while it is away. */
export function bayTraffic(seconds: number): Craft | undefined {
  const t = seconds % BAY_ROUND_S, back = BAY_ROUND_S - DOCKED_S - t;
  if (t < DOCKED_S + POD_FLIGHT_S) return bayFlight(t - DOCKED_S);
  return back < POD_FLIGHT_S ? bayFlight(back) : undefined;
}

/** Turns directions and places in the ring's room (metres, x astern, y up from the floor, z round the ring) into ship space at an angle, and directions back again. */
export function ringFrame(angle: number): { place(p: Point): Point; way(d: Point): Point } {
  const c = Math.cos(angle), s = Math.sin(angle);
  const way = ([x, y, z]: Point): Point => [-x, -y * c - z * s, -y * s + z * c]; // its own inverse
  return {
    place: ([x, y, z]) => { const r = (RING_RADIUS_M - y) / METRES, t = z / METRES; return [RING.x - x / METRES, r * c - t * s, r * s + t * c]; },
    way,
  };
}
/** The same for the pod bay's cabin, which looks to starboard. */
const bayFrame = {
  place: ([x, y, z]: Point): Point => [BAY_CABIN.floor[0] - x / METRES, BAY_CABIN.floor[1] + z / METRES, BAY_CABIN.floor[2] + y / METRES],
  way: ([x, y, z]: Point): Point => [-x, z, y],
};

function eyeOf(room: RoomName, frame: { place(p: Point): Point; way(d: Point): Point }): { eye: Eye; at: Point; right: Point; up: Point; ahead: Point; focal: number } {
  const { eye, look, fov } = cameras[room], at = eye as [number, number, number];
  const ahead = unit([look[0] - at[0], look[1] - at[1], look[2] - at[2]]), right = unit(cross([0, 1, 0], ahead)), up = cross(ahead, right), focal = 1 / Math.tan((fov * Math.PI) / 360);
  return { at, right, up, ahead, focal, eye: { at: frame.place(at), right: frame.way(right), up: frame.way(up), ahead: frame.way(ahead), focal } };
}

const PICTURES: Record<RoomName, readonly string[]> = {
  command: [new URL('./pictures/command.webp', import.meta.url).href],
  ring: [new URL('./pictures/ring.webp', import.meta.url).href, new URL('./pictures/ring-high.webp', import.meta.url).href, new URL('./pictures/ring-low.webp', import.meta.url).href],
  bay: [new URL('./pictures/bay.webp', import.meta.url).href],
};
const EXPOSURE: Record<RoomName, number> = { command: 1.3, ring: 1.3, bay: 1.4 };

const HEAD = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2DShadow;\n';
const FULL = `#version 300 es
out vec2 v_uv;
void main() { v_uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(v_uv * 2.0 - 1.0, 0.0, 1.0); }`;
/** Where each pixel of the room is, which way it faces and its colour: found once, from the shapes the picture was printed from. */
const SHAPE = `${HEAD}in vec2 v_uv;
uniform vec3 u_right, u_up, u_ahead;
uniform float u_focal;
layout(location = 0) out vec4 o_shape;
layout(location = 1) out vec4 o_colour;
${common}
${ringShape}
vec2 scene(vec3 p) { return room(p); }
void main() {
  vec2 f = (v_uv * 2.0 - 1.0) * vec2(16.0 / 9.0, 1.0);
  vec3 rd = normalize(u_right * f.x + u_up * f.y + u_ahead * u_focal);
  float t = 0.05; vec2 hit = vec2(1.0, 0.0);
  for (int i = 0; i < 160; i++) { hit = room(uCam + rd * t); if (hit.x < 0.0006 * t || t > 40.0) break; t += hit.x * 0.85; }
  vec3 p = uCam + rd * t; vec2 e = vec2(1.0, -1.0) * 0.0012;
  vec3 n = normalize(e.xyy * room(p + e.xyy).x + e.yyx * room(p + e.yyx).x + e.yxy * room(p + e.yxy).x + e.xxx * room(p + e.xxx).x);
  o_shape = vec4(n, t > 40.0 ? 0.0 : t);
  o_colour = vec4(paint(hit.y, p, n).col, 1.0);
}`;
/** The sun through the windows. Most pixels are settled by plain sums; only rays that do reach a window are followed past the furniture. */
const SUNLIGHT = `${HEAD}in vec2 v_uv;
uniform vec3 u_right, u_up, u_ahead, u_sun;
uniform float u_focal;
uniform sampler2D u_shape, u_colour;
uniform mat4 u_ship, u_shadow;
uniform sampler2DShadow u_shade;
out vec4 o_light;
${common}
${ringShape}
vec2 scene(vec3 p) { return room(p); }
void main() {
  o_light = vec4(0.0);
  vec4 g = texture(u_shape, v_uv);
  float facing_ = dot(g.xyz, u_sun);
  if (g.w == 0.0 || facing_ < 0.01 || u_sun.x < 0.03) return;
  vec2 f = (v_uv * 2.0 - 1.0) * vec2(16.0 / 9.0, 1.0);
  vec3 p = uCam + normalize(u_right * f.x + u_up * f.y + u_ahead * u_focal) * g.w + g.xyz * 0.015;
  float far = (2.62 - p.x) / u_sun.x;
  vec3 q = curl(p + u_sun * max(0.0, (2.3 - p.x) / u_sun.x));
  if (abs(rep(q.z - 1.2, 2.4)) > 1.03 || abs(q.y - 1.66) > 0.89) return;
  float t = 0.02, lit = 1.0;
  for (int i = 0; i < 90 && t < far; i++) { float d = room(p + u_sun * t).x; lit = min(lit, 0.5 + 30.0 * d / t); if (lit <= 0.0 || d < 0.0004) { lit = 0.0; break; } t += clamp(d * 0.7, 0.006, 0.4); }
  lit = smoothstep(0.0, 1.0, lit);
  // Then the ship itself: the spine, the pods and the engines pass between the ring and the sun.
  vec4 s = u_shadow * (u_ship * vec4(p + u_sun * far, 1.0));
  vec3 at = s.xyz * 0.5 + 0.5; at.z -= 0.001;
  float open = 0.0;
  for (int i = 0; i < 4; i++) open += texture(u_shade, at + vec3(float(i & 1) - 0.5, float(i >> 1) - 0.5, 0.0) * 0.0016) * 0.25;
  lit *= open;
  o_light = vec4(texture(u_colour, v_uv).rgb * facing_ * lit, lit);
}`;
/** Contact shadows for the view outside: how much of each place's surroundings is closed in by what stands near it. Half size; smoothed when used. */
const NOOKS = `${HEAD}in vec2 v_uv;
uniform sampler2D u_depth;
uniform vec2 u_lens;
out vec4 o_open;
float far(vec2 uv) { float d = texture(u_depth, uv).r * 2.0 - 1.0; return ${(2 * FAR * NEAR).toFixed(1)} / (${(FAR + NEAR).toFixed(1)} - d * ${(FAR - NEAR).toFixed(1)}); }
vec3 place(vec2 uv) { return vec3((uv * 2.0 - 1.0) * u_lens, 1.0) * far(uv); }
void main() {
  vec3 p = place(v_uv);
  o_open = vec4(1.0);
  if (p.z > 3000.0) return;
  vec2 px = 1.0 / vec2(textureSize(u_depth, 0));
  // The surface's own direction, from whichever neighbours are on it.
  vec3 r = place(v_uv + vec2(px.x, 0.0)) - p, l = p - place(v_uv - vec2(px.x, 0.0)), u = place(v_uv + vec2(0.0, px.y)) - p, d = p - place(v_uv - vec2(0.0, px.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  if (dot(n, p) > 0.0) n = -n;
  ivec2 cell = ivec2(gl_FragCoord.xy) & 3;
  float turn = float((cell.x * 4 + cell.y * 7 + cell.x * cell.y * 3) & 15) / 16.0, shut = 0.0;
  for (int i = 0; i < 20; i++) {
    float k = (float(i) + turn) / 20.0, a = (float(i) * 2.399963 + turn * 6.2832);
    vec2 at = v_uv + vec2(cos(a), sin(a)) * k * 26.0 / p.z / u_lens * 0.5;
    vec3 to = place(at) - p; float far_ = length(to) + 1e-3;
    shut += max(0.0, dot(n, to) / far_ - 0.12) * smoothstep(34.0, 8.0, far_);
  }
  o_open = vec4(clamp(1.0 - shut / 20.0 * 2.6, 0.0, 1.0));
}`;
const DEVELOP = `${HEAD}in vec2 v_uv;
uniform sampler2D u_base, u_high, u_low, u_outside, u_shape, u_colour, u_sunlit, u_open;
uniform vec3 u_sun;
uniform float u_exposure, u_above, u_day, u_live, u_window, u_nooks;
out vec4 o_colour;
vec3 light(sampler2D from) { return pow(texture(from, v_uv).rgb, vec3(2.2)) * 4.0; }
void main() {
  vec4 base = texture(u_base, v_uv);
  vec3 c = pow(base.rgb, vec3(2.2)) * 4.0;
  if (u_day > 0.0) c += mix(light(u_low), light(u_high), u_above) * u_day;
  if (u_live > 0.0) {
    vec3 paint = texture(u_colour, v_uv).rgb, sun = vec3(1.0, 0.93, 0.80);
    vec4 near = texture(u_sunlit, v_uv);
    c += paint * max(dot(texture(u_shape, v_uv).xyz, u_sun), 0.0) * near.a * sun * 3.0;
    // What the lit patches throw back: strongest close by, and a little everywhere.
    vec3 close = textureLod(u_sunlit, v_uv, 6.0).rgb + textureLod(u_sunlit, v_uv, 7.5).rgb, all = textureLod(u_sunlit, v_uv, 11.0).rgb;
    c += (paint + 0.03) * sun * (close * 1.1 + all * 5.0);
  }
  c *= u_exposure;
  c = pow(clamp(c * (2.51 * c + 0.03) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0), vec3(1.0 / 2.2));
  float open = 1.0;
  if (u_nooks > 0.0) { vec2 h = 1.0 / vec2(textureSize(u_open, 0)); open = 0.25 * (texture(u_open, v_uv + h * vec2(1, 1)).r + texture(u_open, v_uv + h * vec2(-1, 1)).r + texture(u_open, v_uv + h * vec2(1, -1)).r + texture(u_open, v_uv - h).r); }
  if (u_window > 0.0) c = mix(texture(u_outside, v_uv).rgb * open * vec3(0.94, 0.98, 1.0) + 0.010, c, u_live > 0.0 && v_uv.x < 0.42 ? 1.0 : base.a); // the ring's windows are all on the right: no pinholes behind the lockers
  c *= 1.0 - 0.55 * smoothstep(0.25, 1.1, length((v_uv - 0.5) * vec2(1.5, 1.3)));
  o_colour = vec4(c, 1.0);
}`;

async function picture(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

interface Target {
  readonly frame: WebGLFramebuffer;
  readonly textures: readonly WebGLTexture[];
  readonly width: number;
  readonly height: number;
}

export class RoomScene {
  private readonly at = new Map<string, WebGLUniformLocation | null>();
  private readonly develop: WebGLProgram;
  private readonly layers: readonly WebGLTexture[];
  private readonly empty: WebGLVertexArrayObject;
  private readonly outside?: OutsideView;
  private readonly smooth?: WebGLFramebuffer;
  private readonly view?: Target;
  private readonly depth?: WebGLTexture;
  private readonly nooks?: { readonly program: WebGLProgram; readonly open: Target };
  private shape?: Target;
  private sunlit?: Target;
  private sunlight?: WebGLProgram;

  /** Draws `room` on a canvas of its own, whose size (16:9) it keeps. None if the browser cannot: show the room's still instead. */
  static async open(canvas: HTMLCanvasElement, room: RoomName): Promise<RoomScene | undefined> {
    const images = await Promise.all(PICTURES[room].map(picture));
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
    return gl ? new RoomScene(gl, room, images) : undefined;
  }

  private constructor(private readonly gl: WebGL2RenderingContext, readonly room: RoomName, images: readonly HTMLImageElement[]) {
    const { canvas: { width, height } } = gl;
    this.empty = gl.createVertexArray();
    this.develop = compile(gl, FULL, DEVELOP);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    this.layers = images.map((image) => {
      const texture = this.texture(gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
      return texture;
    });
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    if (room === 'command') return; // no windows

    const pod = { ...buildDropPod({ flames: true, number: BAY_CABIN.outer, closed: true, detail: true }), berth: POD_BERTH };
    const ship = buildMothership({ closed: true, detail: true });
    this.outside = room === 'ring'
      ? new OutsideView(gl, { ship }, { middle: [-300, 0, 0], reach: [3400, 1300, 3600] })
      : new OutsideView(gl, { ship, pod }, { middle: [BAY_CABIN.floor[0], 300, 0], reach: [900, 700, 1500] });
    this.view = this.target(width, height, [gl.RGBA8]);
    if (room === 'bay') {
      // The view's depth, for its contact shadows.
      this.depth = this.texture(gl.NEAREST);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, width, height);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.depth, 0);
      this.nooks = { program: compile(gl, FULL, NOOKS), open: this.target(width >> 1, height >> 1, [gl.RGBA8]) };
    }
    this.smooth = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.smooth);
    for (const [format, point] of [[gl.RGBA8, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]]) {
      const buffer = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number), format, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, point, gl.RENDERBUFFER, buffer);
    }
    if (room === 'ring' && gl.getExtension('EXT_color_buffer_float')) this.findShapes(width, height);
  }

  private texture(filter: number): WebGLTexture {
    const { gl } = this, texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, filter);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    return texture;
  }

  private target(width: number, height: number, formats: readonly number[], levels = 1): Target {
    const { gl } = this, frame = gl.createFramebuffer();
    const textures = formats.map((format) => {
      const texture = this.texture(format === gl.RGBA16F ? gl.NEAREST : gl.LINEAR);
      gl.texStorage2D(gl.TEXTURE_2D, levels, format, width, height);
      if (levels > 1) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      return texture;
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    textures.forEach((texture, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, texture, 0));
    gl.drawBuffers(textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    return { frame, textures, width, height };
  }

  private u(program: WebGLProgram, name: string): WebGLUniformLocation | null {
    const key = `${program === this.develop ? 'd' : program === this.nooks?.program ? 'n' : 's'}${name}`;
    let found = this.at.get(key);
    if (found === undefined) this.at.set(key, (found = this.gl.getUniformLocation(program, name)));
    return found;
  }

  private camera(program: WebGLProgram): void {
    const { gl } = this, { at, right, up, ahead, focal } = eyeOf('ring', ringFrame(0));
    gl.useProgram(program);
    for (const [name, v] of [['uCam', at], ['u_right', right], ['u_up', up], ['u_ahead', ahead]] as const) gl.uniform3f(gl.getUniformLocation(program, name), v[0], v[1], v[2]);
    gl.uniform1f(gl.getUniformLocation(program, 'u_focal'), focal);
  }

  private fill(target: Target | null): void {
    const { gl } = this;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.frame ?? null);
    gl.viewport(0, 0, target?.width ?? gl.canvas.width, target?.height ?? gl.canvas.height);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private bind(program: WebGLProgram, textures: readonly (readonly [string, WebGLTexture | undefined])[]): void {
    const { gl } = this;
    textures.forEach(([name, texture], i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, texture ?? this.layers[0]);
      gl.uniform1i(this.u(program, name), i);
    });
  }

  private findShapes(width: number, height: number): void {
    const { gl } = this, program = compile(gl, FULL, SHAPE);
    this.shape = this.target(width, height, [gl.RGBA16F, gl.RGBA8]);
    this.camera(program);
    this.fill(this.shape);
    gl.deleteProgram(program);
    this.sunlit = this.target(width, height, [gl.RGBA8], Math.floor(Math.log2(Math.max(width, height))) + 1);
    this.sunlight = compile(gl, FULL, SUNLIGHT);
    this.camera(this.sunlight);
  }

  /** Draws the room `seconds` into the briefing. `still` is for Reduce motion: one picture, with nothing on the move. */
  draw(seconds: number, still = false): void {
    const { gl, outside, view, smooth } = this;
    const time = still || !flickerAllowed() ? 'steady' : seconds;
    let above = 0.5, day = 0, sun: Point = [0, 1, 0];
    if (outside && view && smooth) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, smooth);
      if (this.room === 'ring') {
        const angle = RING_STILL + (still ? 0 : (seconds / RING_TURN_S) * Math.PI * 2), frame = ringFrame(angle);
        outside.draw(view.width, view.height, eyeOf('ring', frame).eye, { sun: RING_SUN, time, orbit: still ? 0 : seconds * 0.0006, beyond: [-1, 0, 0, -(RING.x - RING.half - 1)] });
        sun = frame.way(RING_SUN);
        // The planet is below the ship: its light comes up at the windows when the ring's floor is towards it, and down when its roof is.
        above = 0.5 - 0.5 * frame.way([0, 0, 1])[1];
        day = 0.6;
        this.castSun(sun, frame);
      } else {
        const pod = bayTraffic(still ? 0 : seconds);
        outside.draw(view.width, view.height, eyeOf('bay', bayFrame).eye, { sun: BAY_SUN, time, floods: pod ? [...BAY_FLOODS, ...engineLight(pod)] : BAY_FLOODS, orbit: still ? 0 : seconds * 0.0006, beyond: [0, 1, 0, CABIN.front + 10] }, pod ? [pod] : []);
      }
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, smooth);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, view.frame);
      gl.blitFramebuffer(0, 0, view.width, view.height, 0, 0, view.width, view.height, gl.COLOR_BUFFER_BIT | (this.depth ? gl.DEPTH_BUFFER_BIT : 0), gl.NEAREST);
      if (this.nooks) this.findNooks();
    }
    gl.useProgram(this.develop);
    this.bind(this.develop, [['u_base', this.layers[0]], ['u_high', this.layers[1]], ['u_low', this.layers[2]], ['u_outside', view?.textures[0]], ['u_shape', this.shape?.textures[0]], ['u_colour', this.shape?.textures[1]], ['u_sunlit', this.sunlit?.textures[0]], ['u_open', this.nooks?.open.textures[0]]]);
    gl.uniform1f(this.u(this.develop, 'u_nooks'), this.nooks ? 1 : 0);
    gl.uniform3f(this.u(this.develop, 'u_sun'), sun[0], sun[1], sun[2]);
    gl.uniform1f(this.u(this.develop, 'u_exposure'), EXPOSURE[this.room]);
    gl.uniform1f(this.u(this.develop, 'u_above'), above);
    gl.uniform1f(this.u(this.develop, 'u_day'), day);
    gl.uniform1f(this.u(this.develop, 'u_live'), this.sunlit ? 1 : 0);
    gl.uniform1f(this.u(this.develop, 'u_window'), outside ? 1 : 0);
    this.fill(null);
  }

  private findNooks(): void {
    const { gl, nooks, depth } = this;
    if (!nooks || !depth) return;
    const { focal } = eyeOf('bay', bayFrame);
    gl.useProgram(nooks.program);
    this.bind(nooks.program, [['u_depth', depth]]);
    gl.uniform2f(this.u(nooks.program, 'u_lens'), 16 / 9 / focal, 1 / focal);
    this.fill(nooks.open);
  }

  private castSun(sun: Point, frame: ReturnType<typeof ringFrame>): void {
    const { gl, sunlight, sunlit, shape, outside } = this;
    if (!sunlight || !sunlit || !shape || !outside) return;
    const o = frame.place([0, 0, 0]), columns = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Point[]).map((axis) => frame.way(axis).map((v) => v / METRES));
    gl.useProgram(sunlight);
    this.bind(sunlight, [['u_shape', shape.textures[0]], ['u_colour', shape.textures[1]], ['u_shade', outside.shadowMap]]);
    gl.uniform3f(this.u(sunlight, 'u_sun'), sun[0], sun[1], sun[2]);
    gl.uniformMatrix4fv(this.u(sunlight, 'u_ship'), false, [...columns[0], 0, ...columns[1], 0, ...columns[2], 0, ...o, 1]);
    gl.uniformMatrix4fv(this.u(sunlight, 'u_shadow'), false, outside.shadowMatrix);
    this.fill(sunlit);
    gl.bindTexture(gl.TEXTURE_2D, sunlit.textures[0]);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  /** Gives the graphics memory back; the canvas cannot be drawn on again. */
  close(): void {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

const [bayX, bayY] = BAY_CABIN.floor;
/** Lamps under the cabin's eaves and on the gantries either side of the pods. */
const BAY_FLOODS: readonly Flood[] = [
  ...[-58, 58].map((x): Flood => ({ at: [bayX + x, bayY + 20, CABIN.roof + 8], colour: [0.62, 0.66, 0.72], reach: 300 })),
  ...[-150, 150].flatMap((x) => [250, 440].map((y): Flood => ({ at: [bayX + x, y, 70], colour: [1.0, 0.88, 0.70], reach: 74 }))),
];

/** What a pod's burning engines throw on its own side and on the ship round it: a light at either end, below the side that faces the cabin. */
function engineLight({ x, y, z, heading, engines = 0 }: Craft): Flood[] {
  if (engines <= 0) return [];
  const c = Math.cos(heading), s = Math.sin(heading);
  return [-1, 1].map((end) => ({ at: [x + end * 95 * c + 135 * s, y + end * 95 * s - 135 * c, z - 110], colour: [3.4 * engines, 1.6 * engines, 0.55 * engines], reach: 105 }));
}
