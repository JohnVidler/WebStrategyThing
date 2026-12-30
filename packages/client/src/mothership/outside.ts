/**
 * The mothership seen from anywhere: from a window in it, from beside it, or flat for a blueprint. The same mesh, paint
 * and lights as the menu's ship (`ship.ts` looks straight down only), with the planet it is over. It draws into whatever
 * framebuffer is bound, on a WebGL2 context of its owner's.
 */
import { STRIDE, type Point } from './builder';
import { BEACON_STEADY, WELD_STEADY, beaconLevel, weldLevel } from './flight';
import type { ShipModel } from './model';
import type { Craft } from './ship';
import { SHADOW_FRAGMENT, SHADOW_VERTEX, hullFragment, hullVertex } from './shaders';

/** A camera: where it is and which way it looks (unit vectors, ship space). `focal` is 1 / tan(half the angle of view, up and down). */
export interface Eye {
  readonly at: Point;
  readonly right: Point;
  readonly up: Point;
  readonly ahead: Point;
  readonly focal: number;
}

/** A floodlight near the camera: it lights by the inverse square, `reach` ship px being where it has fallen to half. */
export interface Flood {
  readonly at: Point;
  readonly colour: readonly [number, number, number];
  readonly reach: number;
}

export interface OutsideLook {
  /** Towards the sun, ship space. */
  readonly sun: Point;
  readonly floods?: readonly Flood[];
  /** The spin habitat's angle. */
  readonly spin?: number;
  /** Seconds, for beacons, welders and jets; `'steady'` when nothing may flash or move. */
  readonly time: number | 'steady';
  /** How far the planet has gone by, radians. */
  readonly orbit?: number;
  readonly brightness?: number;
  /** Leaves out what is on the near side of a plane: [x, y, z, d] keeps points with x*px + y*py + z*pz > d. */
  readonly beyond?: readonly [number, number, number, number];
}

const MOST_FLOODS = 8;
/** The nearest and farthest things drawn, ship px; for whoever reads the depth afterwards. */
export const NEAR = 6;
export const FAR = 14000;
const LIGHT_FLOATS = 10;
const PROJECT = `
uniform mat4 u_craft;
uniform mat4 u_eye;
vec4 project(vec3 p) { return u_eye * vec4(p, 1.0); }`;

const FRAGMENT = hullFragment({
  fine: 0.32,
  declare: `
uniform mat4 u_craft; // the vertex shader's own
float gloss = 0.3;
/** Slope of a rounded head of radius r at d from its middle. */
vec2 dome(vec2 d, float r) { float l = length(d); return l < r ? d / r * 1.1 : vec2(0.0); }
uniform int u_floods;
uniform vec3 u_floodAt[${MOST_FLOODS}];
uniform vec4 u_floodLook[${MOST_FLOODS}];
uniform vec4 u_beyond;
uniform vec3 u_from;`,
  first: '  if (dot(v_at, u_beyond.xyz) < u_beyond.w) discard;\n',
  // What the menu's distant ship has no use for: ribs that catch the light, seams with a lip, rivets, scuffs, stencils. All of it
  // fades out where it would be finer than a pixel.
  dress: `
  {
    mat3 turn = mat3(u_craft);
    vec3 own = transpose(turn) * n, side_ = abs(own);
    bool flat_ = side_.z >= side_.x && side_.z >= side_.y;
    vec3 along = flat_ || side_.y >= side_.x ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0), across = flat_ ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
    float px = max(fwidth(uv.x), fwidth(uv.y)), small = 1.0 - smoothstep(0.22, 0.7, px), middling = 1.0 - smoothstep(0.7, 2.4, px);
    vec2 slope = vec2(0.0);
    float inner = smoothstep(1.0, 2.2, v_dist);
    if (v_surface == 2) {
      ink = 0.0;
      float at = fract(uv.x / 7.0) * 7.0, wall = smoothstep(0.7, 1.1, at) * (1.0 - smoothstep(1.7, 2.1, at)) - smoothstep(4.9, 5.3, at) * (1.0 - smoothstep(5.9, 6.3, at));
      float crest = smoothstep(1.2, 2.0, at) * (1.0 - smoothstep(5.0, 5.8, at));
      slope.x = -wall * 0.95 * inner * middling;
      base = v_colour.rgb * mix(0.62, 1.04, mix(0.6, crest, middling)) * (0.94 + 0.12 * hash(vec2(floor(uv.x / 98.0), 4.0)));
      gloss = 0.42;
    } else if (v_surface == 0 || v_surface == 1 || v_surface == 7) {
      // Panels in courses, each with its own tone, a groove round it and rivets inside the groove.
      vec2 size = vec2(34.0, 19.0); float course = floor(uv.y / size.y); float shift_ = hash(vec2(course, 13.0)) * 34.0;
      vec2 cell = vec2(floor((uv.x + shift_) / size.x), course), in_ = vec2(fract((uv.x + shift_) / size.x) * size.x, fract(uv.y / size.y) * size.y);
      vec2 left = min(in_, size - in_), way = sign(in_ - size * 0.5);
      float big = step(6.0, max(v_dist, 0.0)) * step(v_dist, 5000.0);
      float seam = min(left.x, left.y), groove = 1.0 - smoothstep(0.14, 0.34, seam);
      base *= mix(1.0, 0.90 + 0.18 * hash(cell + 3.0), middling);
      base *= 1.0 - 0.6 * groove * big * middling;
      slope += (left.x < left.y ? vec2(way.x, 0.0) : vec2(0.0, way.y)) * smoothstep(0.7, 0.3, seam) * (1.0 - groove) * 0.7 * big * small;
      vec2 pitch = fract(in_ / 3.4) * 3.4 - 1.7;
      vec2 rivet = left.x < left.y ? vec2(left.x - 1.5, pitch.y) : vec2(pitch.x, left.y - 1.5);
      float bolts = step(length(rivet), 0.42) * big * small;
      slope += dome(vec2(rivet.x * (left.x < left.y ? -way.x : 1.0), rivet.y * (left.x < left.y ? 1.0 : -way.y)), 0.42) * bolts;
      base *= 1.0 + 0.15 * bolts;
      // A stencilled notice on the odd panel: a few lines of marks.
      if (hash(cell + 61.0) > 0.86) {
        vec2 q = in_ - vec2(6.0, 6.0); float row = floor(q.y / 1.5);
        float word = step(0.32, hash(floor(vec2(q.x / 0.8, row)) + cell)) * step(q.x, 7.0 + 5.0 * hash(vec2(row, cell.x)));
        base = mix(base, vec3(0.62, 0.66, 0.70), 0.75 * word * step(0.35, fract(q.y / 1.5)) * step(0.0, q.x) * step(0.0, q.y) * step(q.y, 4.5) * big * small);
      }
      gloss = 0.28 + 0.3 * hash(cell + 29.0);
    } else gloss = 0.35;
    // Use: grime in the lee of things, runs down the walls, scratches, paint gone from the corners.
    float dirt = noise(uv / 23.0 + 5.0) * 0.6 + noise(uv / 6.0) * 0.4, grain = noise(uv * 1.7);
    base *= mix(1.0, 0.72 + 0.5 * dirt, 0.85);
    if (!flat_) base *= 1.0 - 0.30 * smoothstep(0.55, 0.85, noise(vec2(uv.x / 1.9, uv.y / 34.0))) * middling;
    float scratch = smoothstep(0.80, 0.9, noise(vec2(uv.x * 0.22 + uv.y * 0.05, uv.y * 2.6))) * smoothstep(0.5, 0.7, noise(uv / 11.0));
    float worn = max(scratch * 0.5, (1.0 - smoothstep(0.35, 1.5, v_dist + grain * 1.2)) * smoothstep(0.38, 0.6, dirt)) * middling;
    base = mix(base, vec3(0.50, 0.54, 0.58), worn * 0.7);
    gloss = clamp(gloss + worn * 0.3 - (dirt - 0.5) * 0.35, 0.05, 0.9);
    slope += (vec2(noise(uv * 0.31), noise(uv * 0.31 + 40.0)) - 0.5) * 0.07; // plate is never quite flat
    n = normalize(n + turn * (along * -slope.x + across * -slope.y));
  }
`,
  // A shoulder, so floodlit white paint keeps its shape.
  develop: '  c = c * (1.0 + 0.10 * c) / (1.0 + 0.52 * c) * 1.22;\n',
  more: `
  vec3 look = normalize(u_from - v_at);
  for (int i = 0; i < u_floods; i++) {
    vec3 to = u_floodAt[i] - v_at; float d = length(to); to /= d;
    float k = 1.0 / (1.0 + d * d / (u_floodLook[i].w * u_floodLook[i].w));
    light += u_floodLook[i].rgb * k * max(dot(n, to), 0.0);
    shine += u_floodLook[i].rgb * k * mix(0.05, 0.55, gloss * gloss) * pow(max(dot(n, normalize(to + look)), 0.0), mix(10.0, 90.0, gloss)) * (1.0 - ink);
  }
  // The planet's glow from below and the dark above, seen in whatever is polished.
  vec3 back = reflect(-look, n);
  shine += mix(vec3(0.10, 0.17, 0.26), vec3(0.02, 0.025, 0.035), smoothstep(-0.5, 0.25, back.z)) * gloss * (0.25 + 0.75 * pow(1.0 - max(dot(n, look), 0.0), 4.0)) * (1.0 - ink);
`,
});

/** The planet and the stars. The planet wears the game's own map colours, as on the menu: slate ground with its grid and contours, grey rock, water, a little lava, under drifting cloud. */
const SKY_VERTEX = `#version 300 es
out vec2 v_ndc;
void main() { v_ndc = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0; gl_Position = vec4(v_ndc, 0.99999, 1.0); }`;
const SKY_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_ndc;
uniform vec3 u_right, u_up, u_ahead, u_sun;
uniform vec2 u_lens;
uniform float u_orbit, u_dim;
out vec4 o_colour;
float h3(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vn(vec3 p) { vec3 i = floor(p), f = fract(p); f *= f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
const float TOP = 1.075; // the ship's distance from the planet's middle, in planet radii
void main() {
  vec3 rd = normalize(u_right * v_ndc.x * u_lens.x + u_up * v_ndc.y * u_lens.y + u_ahead);
  float b = -rd.z * TOP, c = TOP * TOP - 1.0, h = b * b - c;
  vec3 cell = floor(rd * 210.0), in_ = fract(rd * 210.0) - 0.5;
  vec3 col = vec3(smoothstep(0.35, 0.05, length(in_)) * step(0.9972, h3(cell + 40.0)) * (0.3 + 0.7 * h3(cell)));
  // How near the ray comes to the planet, for the air at its edge.
  float near = sqrt(max(0.0, TOP * TOP - b * b));
  float lit = max(0.0, u_sun.z * 0.8 + 0.35);
  if (b > 0.0 && h > 0.0) {
    float t = b - sqrt(h);
    vec3 n = vec3(0.0, 0.0, TOP) + rd * t;
    float co = cos(u_orbit), si = sin(u_orbit);
    vec3 g = vec3(n.x * co + n.z * si, n.y, -n.x * si + n.z * co);
    float slant = max(0.05, -dot(n, rd)), fine = smoothstep(0.08, 0.5, slant);
    float rock = fbm(g * 21.0), wet = fbm(g * 9.0 + 11.0), hot = fbm(g * 13.0 + 23.0);
    vec3 land = vec3(0.105, 0.135, 0.175);
    vec2 q = abs(fract(g.xy * 90.0) - 0.5);
    land = mix(land, vec3(0.17, 0.21, 0.27), 0.7 * fine * smoothstep(0.46, 0.49, max(q.x, q.y)));
    float tier = smoothstep(0.52, 0.53, rock) + smoothstep(0.57, 0.58, rock) + smoothstep(0.62, 0.63, rock);
    land = mix(land, vec3(0.21, 0.24, 0.29) + 0.045 * tier, min(tier, 1.0));
    land += 0.16 * fine * (smoothstep(0.008, 0.0, abs(rock - 0.525)) + 0.6 * smoothstep(0.006, 0.0, abs(rock - 0.575)));
    land = mix(land, vec3(0.055, 0.15, 0.26), smoothstep(0.55, 0.56, wet) * (1.0 - min(tier, 1.0)));
    float lava = smoothstep(0.645, 0.70, hot) * (1.0 - min(tier, 1.0));
    land *= 0.55 + 0.9 * fbm(g * 110.0);
    float day = smoothstep(-0.12, 0.35, dot(n, u_sun));
    col = land * (0.22 + 1.05 * day) + vec3(1.0, 0.34, 0.08) * lava * 0.8;
    float cloud = smoothstep(0.53, 0.84, fbm(g * vec3(6.0, 9.0, 6.0) + 1.6 * fbm(g * 5.0 + u_orbit * 0.6)));
    float under = smoothstep(0.50, 0.76, fbm((g + 0.004 * u_sun) * vec3(6.0, 9.0, 6.0) + 1.6 * fbm(g * 5.0 + u_orbit * 0.6)));
    col *= 1.0 - 0.35 * under * day;
    col = mix(col, vec3(0.55, 0.62, 0.70) * (0.12 + 0.95 * day) * (0.2 + 1.55 * fbm(g * vec3(70.0, 130.0, 70.0))), cloud * 0.72);
    float haze = pow(1.0 - slant, 3.5);
    col = mix(col, vec3(0.30, 0.50, 0.74) * (0.08 + day), 0.75 * haze);
  } else if (b > 0.0) {
    float off = near - 1.0;
    col += vec3(0.24, 0.48, 0.82) * exp(-off * 210.0) * lit;
  }
  o_colour = vec4(col * u_dim, 1.0);
}`;

const LIGHT_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec3 a_at;
layout(location = 2) in vec4 a_look;
layout(location = 3) in vec3 a_way; // which way it blows, and none for a round light; its length is how far
uniform vec2 u_lens;
uniform vec4 u_beyond;
out vec2 v_corner;
out vec4 v_look;
flat out float v_long;
${PROJECT}
void main() {
  vec3 at = (u_craft * vec4(a_at, 1.0)).xyz;
  vec4 p = project(at);
  float far = length(a_way);
  v_long = far;
  v_look = a_look;
  v_corner = a_corner;
  float r = a_look.w;
  if (far > 0.5) {
    vec4 q = project((u_craft * vec4(a_at + a_way, 1.0)).xyz);
    vec2 along = q.xy / q.w * vec2(1.0 / u_lens.y * u_lens.x, 1.0) - p.xy / p.w * vec2(1.0 / u_lens.y * u_lens.x, 1.0);
    vec2 side = normalize(vec2(-along.y, along.x) + 1e-5);
    float s = a_corner.x * 0.5 + 0.5;
    v_corner = vec2(s, a_corner.y);
    p = mix(p, q, s);
    p.xy += side * a_corner.y * r * (0.35 + 0.65 * s) / u_lens;
  } else {
    p.xy += a_corner * r / u_lens;
    p.z -= ${(2 * NEAR).toFixed(1)} * 12.0 / p.w; // 12 ship px nearer, whatever the distance, so it clears its own fitting and nothing else
  }
  gl_Position = dot(at, u_beyond.xyz) < u_beyond.w || a_look.x + a_look.y + a_look.z < 0.002 ? vec4(2.0, 2.0, 2.0, 1.0) : p;
}`;
const LIGHT_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_corner;
in vec4 v_look;
flat in float v_long;
out vec4 o_colour;
void main() {
  if (v_long > 0.5) {
    float body = exp(-v_corner.y * v_corner.y * 5.0) * pow(1.0 - v_corner.x, 1.7);
    o_colour = vec4((v_look.rgb * body + vec3(1.0, 0.95, 0.85) * exp(-v_corner.y * v_corner.y * 22.0) * exp(-v_corner.x * 5.0) * max(v_look.r, v_look.b) * 0.8), 0.0);
    return;
  }
  float d = length(v_corner);
  if (d > 1.0) discard;
  float soft = (1.0 - d) * (1.0 - d);
  o_colour = vec4(v_look.rgb * (soft * soft + smoothstep(0.09, 0.03, d) * 0.9), 0.0);
}`;

/**
 * A pod's lift engines as they look from near by: a volume of burning gas under each bell, looked through rather than painted
 * on a ribbon, so it has a proper width from every side. One box, in the pod's own space, holds all of them.
 */
const PLUME_LONG = 1050;
const PLUME_WIDE = 190;
const PLUME_VERTEX = `#version 300 es
precision highp float;
uniform vec3 u_low, u_high;
out vec3 v_own;
${PROJECT}
void main() {
  // The three corners of each of a cube's twelve triangles.
  int face = gl_VertexID / 6, k = gl_VertexID % 6;
  vec2 q = vec2(k == 1 || k == 2 || k == 4 ? 1.0 : 0.0, k == 2 || k == 4 || k == 5 ? 1.0 : 0.0);
  int axis = face / 2; bool far = face % 2 == 1;
  vec3 c = vec3(far ? 1.0 : 0.0, far ? q : q.yx);
  c = axis == 0 ? c : axis == 1 ? c.zxy : c.yzx;
  v_own = mix(u_low, u_high, c);
  gl_Position = project((u_craft * vec4(v_own, 1.0)).xyz);
}`;
const PLUME_FRAGMENT = `#version 300 es
precision highp float;
in vec3 v_own;
uniform vec3 u_low, u_high, u_eyeOwn, u_bells[4];
uniform float u_burn, u_time;
out vec4 o_colour;
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
/** What the gas gives off \`d\` below its bell and \`r\` from the middle of its stream. */
vec3 burning(float d, float r, float seed) {
  if (d < 0.0) return vec3(0.0);
  float far = d / ${PLUME_LONG.toFixed(1)}, fade = 1.0 - smoothstep(0.35, 1.0, far);
  // Nothing outside holds it in, so it opens out at once: a sheath, a hot stream inside it and a white core in the throat.
  float wide = 18.0 + 0.66 * d / (1.0 + d / 420.0), hot = 15.0 + 0.20 * d / (1.0 + d / 700.0), core = 11.0 + 0.045 * d;
  float flow = 1.0 + 0.16 * sin(d * 0.052 - u_time * 19.0 + seed) * sin(d * 0.021 - u_time * 12.0 + seed * 1.7);
  float thin = 1.0 / (1.0 + d / 130.0);
  vec3 e = vec3(1.0, 0.36, 0.09) * exp(-r * r / (wide * wide) * 2.6) * 0.030 * thin * flow;
  e += vec3(1.0, 0.50, 0.13) * exp(-r * r / (hot * hot) * 1.8) * 0.044 * exp(-d / 360.0) * flow;
  e += vec3(1.0, 0.90, 0.72) * exp(-r * r / (core * core) * 1.8) * 0.12 * exp(-d / 90.0);
  // Shock diamonds: knots along the core, each closer to the last and fainter.
  float knot = pow(0.5 + 0.5 * cos(6.2832 * (d / 62.0 + d * d / 90000.0) - 2.2), 6.0);
  e += vec3(1.0, 0.86, 0.66) * knot * exp(-r * r / 90.0) * 0.20 * exp(-d / 260.0);
  return e * fade * smoothstep(0.0, 5.0, d);
}
void main() {
  vec3 rd = normalize(v_own - u_eyeOwn);
  vec3 a = (u_low - u_eyeOwn) / rd, b = (u_high - u_eyeOwn) / rd, lo = min(a, b), hi = max(a, b);
  float from = max(max(lo.x, lo.y), max(lo.z, 0.0)), to = min(hi.x, min(hi.y, hi.z));
  if (to <= from) discard;
  float flat_ = max(dot(rd.xy, rd.xy), 0.0025), jitter = h2(gl_FragCoord.xy) - 0.5;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    // Samples crowd in where the ray passes nearest the middle of the stream, and reach as far as the gas does.
    vec2 off = u_eyeOwn.xy - u_bells[i].xy;
    float mid = clamp(-dot(off, rd.xy) / flat_, from, to), reach = ${PLUME_WIDE.toFixed(1)} / sqrt(flat_);
    for (int k = 0; k < 18; k++) {
      float u = (float(k) + 0.5 + jitter * 0.8) / 9.0 - 1.0, t = mid + reach * u * u * u;
      if (t < from || t > to) continue;
      vec3 p = u_eyeOwn + rd * t;
      sum += burning(u_bells[i].z - p.z, length(p.xy - u_bells[i].xy), float(i) * 2.1) * reach * 3.0 * u * u / 9.0;
    }
  }
  o_colour = vec4(1.0 - exp(-sum * u_burn), 0.0);
}`;

export function compile(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const program = gl.createProgram();
  for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`outside shader: ${gl.getShaderInfoLog(shader)}`);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`outside shader: ${gl.getProgramInfoLog(program)}`);
  return program;
}

const dot = (a: Point, b: Point): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a: Point): Point => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** A camera at `at` that looks at `to`, the right way up. */
export function lookAt(at: Point, to: Point, fov: number): Eye {
  const ahead = unit([to[0] - at[0], to[1] - at[1], to[2] - at[2]]), right = unit(cross([0, 0, 1], ahead));
  return { at, ahead, right, up: cross(ahead, right), focal: 1 / Math.tan((fov * Math.PI) / 360) };
}

interface Loaded {
  readonly model: ShipModel;
  readonly hull: WebGLVertexArrayObject;
  readonly lit: WebGLVertexArrayObject;
  readonly buffer: WebGLBuffer;
  readonly lights: Float32Array<ArrayBuffer>;
}

const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

export class OutsideView {
  private readonly hull: WebGLProgram;
  private readonly sky: WebGLProgram;
  private readonly light: WebGLProgram;
  private readonly cast: WebGLProgram;
  private readonly plume?: WebGLProgram;
  /** The bells a pod's lift engines burn from, in its own space. */
  private readonly bells: readonly Point[] = [];
  private readonly at = new Map<string, WebGLUniformLocation | null>();
  private readonly ship: Loaded;
  private readonly spinner?: Loaded;
  private readonly pod?: Loaded;
  private readonly empty: WebGLVertexArrayObject;
  readonly shadowMap: WebGLTexture;
  private readonly shadowTarget: WebGLFramebuffer;
  /** Ship space to the shadow picture's -1..1, for anyone else who wants to know whether the ship is in the sun's way. */
  readonly shadowMatrix = new Float32Array(16);
  private readonly eye = new Float32Array(16);
  private readonly craft = new Float32Array(IDENTITY);
  private readonly turned = new Float32Array(IDENTITY);
  private litFor = '';

  /** `box` is what the sun's shadows have to cover: its middle and half its length, width and depth (ship px). `pod` is drawn wherever a craft is. */
  constructor(private readonly gl: WebGL2RenderingContext, models: { ship: ShipModel; spinner?: ShipModel; pod?: ShipModel }, private readonly box: { middle: Point; reach: readonly [number, number, number] }) {
    this.hull = compile(gl, hullVertex(PROJECT), FRAGMENT);
    this.sky = compile(gl, SKY_VERTEX, SKY_FRAGMENT);
    this.light = compile(gl, LIGHT_VERTEX, LIGHT_FRAGMENT);
    this.cast = compile(gl, SHADOW_VERTEX, SHADOW_FRAGMENT);
    this.ship = this.load(models.ship);
    if (models.spinner) this.spinner = this.load(models.spinner);
    if (models.pod) {
      this.pod = this.load(models.pod);
      this.bells = models.pod.glows.filter((g) => g.down && g.stretch).map((g) => g.at).slice(0, 4);
      if (this.bells.length === 4) this.plume = compile(gl, PLUME_VERTEX, PLUME_FRAGMENT);
    }
    this.empty = gl.createVertexArray();
    this.shadowMap = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadowMap);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT16, 4096, 2048);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    this.shadowTarget = gl.createFramebuffer();
    const bound = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowMap, 0);
    gl.drawBuffers([gl.NONE]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, bound);
  }

  private u(program: WebGLProgram, tag: string, name: string): WebGLUniformLocation | null {
    const key = tag + name;
    let found = this.at.get(key);
    if (found === undefined) this.at.set(key, (found = this.gl.getUniformLocation(program, name)));
    return found;
  }

  private load(model: ShipModel): Loaded {
    const { gl } = this;
    const hull = gl.createVertexArray();
    gl.bindVertexArray(hull);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, model.vertices, gl.STATIC_DRAW);
    const attributes: [number, number, boolean, number][] = [[3, gl.FLOAT, false, 0], [4, gl.BYTE, true, 12], [4, gl.BYTE, true, 16], [4, gl.UNSIGNED_BYTE, true, 20], [1, gl.FLOAT, false, 24], [2, gl.FLOAT, false, 28]];
    attributes.forEach(([size, type, norm, offset], i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, type, norm, STRIDE, offset);
    });
    const { glows, beacons } = model;
    const lights = new Float32Array((glows.length + beacons.length) * LIGHT_FLOATS);
    const put = (i: number, at: Point, radius: number, way: Point): void => lights.set([...at, 0, 0, 0, radius, ...way], i * LIGHT_FLOATS);
    glows.forEach((g, i) => {
      const far = g.radius * (g.stretch ?? 0);
      const way: Point = !g.stretch ? [0, 0, 0] : g.down ? [0, 0, -far] : [-Math.cos(g.turn ?? 0) * far, -Math.sin(g.turn ?? 0) * far, 0];
      put(i, g.at, g.radius * (g.stretch ? 0.6 : 0.8), way);
    });
    beacons.forEach((b, i) => put(glows.length + i, b.at, (b.radius ?? 120) * 0.45, [0, 0, 0]));
    const lit = gl.createVertexArray();
    gl.bindVertexArray(lit);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, lights, gl.DYNAMIC_DRAW);
    for (const [i, size, offset] of [[1, 3, 0], [2, 4, 12], [3, 3, 28]]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, LIGHT_FLOATS * 4, offset);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.bindVertexArray(null);
    return { model, hull, lit, buffer, lights };
  }

  /** Draws what the sun cannot reach; only again when the sun or a pod has moved. */
  private shade(sun: Point, crafts: readonly Craft[]): void {
    const key = `${sun.join()}|${this.pod ? crafts.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)},${c.z.toFixed(1)}`).join() : ''}`;
    if (key === this.litFor) return;
    this.litFor = key;
    const { gl, box } = this;
    const [x, y, z] = sun;
    const u = unit([1 - x * x, -x * y, -x * z]), v = cross(sun, u);
    const [ex, ey, ez] = box.reach;
    this.shadowMatrix.set([u[0] / ex, v[0] / ey, -x / ez, 0, u[1] / ex, v[1] / ey, -y / ez, 0, u[2] / ex, v[2] / ey, -z / ez, 0, -dot(u, box.middle) / ex, -dot(v, box.middle) / ey, dot(sun, box.middle) / ez, 1]);
    const bound = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null, port = gl.getParameter(gl.VIEWPORT) as Int32Array;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget);
    gl.viewport(0, 0, 4096, 2048);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.cast);
    const at = this.u(this.cast, 'c', 'u_shadow');
    gl.uniformMatrix4fv(at, false, this.shadowMatrix);
    gl.bindVertexArray(this.ship.hull);
    gl.drawArrays(gl.TRIANGLES, 0, this.ship.model.count);
    if (this.pod) {
      for (const c of crafts) {
        gl.uniformMatrix4fv(at, false, times(this.shadowMatrix, this.place(c)));
        gl.bindVertexArray(this.pod.hull);
        gl.drawArrays(gl.TRIANGLES, 0, this.pod.model.count);
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, bound);
    gl.viewport(port[0], port[1], port[2], port[3]);
  }

  /** A craft's own space to the ship's. */
  private place({ x, y, z, heading, roll }: Craft): Float32Array<ArrayBuffer> {
    const c = Math.cos(heading), s = Math.sin(heading), rc = Math.cos(roll), rs = Math.sin(roll);
    this.craft.set([c, s, 0, 0, -s * rc, c * rc, rs, 0, s * rs, -c * rs, rc, 0, x, y, z, 1]);
    return this.craft;
  }

  private lights(of: Loaded, time: number | 'steady', matrix: Float32Array<ArrayBuffer>, craft?: Craft): void {
    const { gl } = this;
    const { glows, beacons } = of.model;
    const set = (i: number, colour: number, k: number): void => {
      for (let c = 0; c < 3; c++) of.lights[i * LIGHT_FLOATS + 3 + c] = (((colour >> (16 - c * 8)) & 255) / 255) * k;
    };
    glows.forEach((g, i) => {
      const flicker = g.weld === undefined ? 1 : time === 'steady' ? WELD_STEADY : weldLevel(time, g.weld);
      // The main drive is out of sight or too close to look right from the ship itself.
      const on = g.down ? 0 : g.jet !== undefined ? craft?.jets?.[g.jet] ?? 0 : g.engine ? (g.drive ? 0 : craft?.engines ?? 0) : 1;
      set(i, g.colour, g.power * flicker * on);
    });
    beacons.forEach((b, i) => set(glows.length + i, b.colour, (time === 'steady' ? BEACON_STEADY : beaconLevel(time, b.delay) * 1.3) * (craft?.lamps ?? 1)));
    gl.bindBuffer(gl.ARRAY_BUFFER, of.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, of.lights);
    gl.uniformMatrix4fv(this.u(this.light, 'l', 'u_craft'), false, matrix);
    gl.bindVertexArray(of.lit);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, glows.length + beacons.length);
  }

  private burn(plume: WebGLProgram, craft: Craft, time: number | 'steady', from: Point): void {
    const { gl, bells } = this, engines = craft.engines ?? 0;
    if (engines <= 0) return;
    const u = (name: string): WebGLUniformLocation | null => this.u(plume, 'p', name), m = this.place(craft);
    const d = [from[0] - m[12], from[1] - m[13], from[2] - m[14]];
    const own = [0, 1, 2].map((i) => m[i * 4] * d[0] + m[i * 4 + 1] * d[1] + m[i * 4 + 2] * d[2]);
    const reach = [0, 1].map((i) => Math.max(...bells.map((b) => Math.abs(b[i]))) + PLUME_WIDE), z = bells[0][2];
    gl.useProgram(plume);
    gl.uniformMatrix4fv(u('u_eye'), false, this.eye);
    gl.uniformMatrix4fv(u('u_craft'), false, m);
    gl.uniform3f(u('u_low'), -reach[0], -reach[1], z - PLUME_LONG);
    gl.uniform3f(u('u_high'), reach[0], reach[1], z);
    gl.uniform3f(u('u_eyeOwn'), own[0], own[1], own[2]);
    gl.uniform3fv(u('u_bells[0]'), bells.flat());
    gl.uniform1f(u('u_burn'), engines);
    gl.uniform1f(u('u_time'), time === 'steady' ? 0 : time % 1000);
    // Bright gas in front of bright cloud must not add up to a flat white.
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.FRONT); // ship space is left-handed
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 36);
    gl.cullFace(gl.BACK);
    gl.disable(gl.CULL_FACE);
  }

  /** Draws one frame into the bound framebuffer (`width` x `height`, with a depth buffer). */
  draw(width: number, height: number, eye: Eye, look: OutsideLook, crafts: readonly Craft[] = []): void {
    const { gl } = this;
    const { sun, floods = [], spin = 0, time, orbit = 0, brightness = 1, beyond = [0, 0, 0, -1] } = look;
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    this.shade(sun, crafts);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const wide = width / height, near = NEAR, far = FAR;
    const { at, right, up, ahead, focal } = eye;
    const a = (far + near) / (far - near), b = (-2 * far * near) / (far - near);
    const row = (v: Point, k: number): [number, number, number, number] => [v[0] * k, v[1] * k, v[2] * k, -dot(v, at) * k];
    const X = row(right, focal / wide), Y = row(up, focal), W = row(ahead, 1);
    for (let i = 0; i < 4; i++) this.eye.set([X[i], Y[i], W[i] * a + (i === 3 ? b : 0), W[i]], i * 4);

    gl.useProgram(this.sky);
    for (const [name, v] of [['u_right', right], ['u_up', up], ['u_ahead', ahead], ['u_sun', sun]] as const) gl.uniform3f(this.u(this.sky, 's', name), v[0], v[1], v[2]);
    gl.uniform2f(this.u(this.sky, 's', 'u_lens'), wide / focal, 1 / focal);
    gl.uniform1f(this.u(this.sky, 's', 'u_orbit'), orbit);
    gl.uniform1f(this.u(this.sky, 's', 'u_dim'), brightness);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const h = (name: string): WebGLUniformLocation | null => this.u(this.hull, 'h', name);
    gl.useProgram(this.hull);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowMap);
    gl.uniform1i(h('u_shade'), 0);
    gl.uniformMatrix4fv(h('u_eye'), false, this.eye);
    gl.uniformMatrix4fv(h('u_shadow'), false, this.shadowMatrix);
    gl.uniform3f(h('u_sun'), sun[0], sun[1], sun[2]);
    gl.uniform3f(h('u_from'), at[0], at[1], at[2]);
    gl.uniform4f(h('u_beyond'), beyond[0], beyond[1], beyond[2], beyond[3]);
    gl.uniform1f(h('u_dim'), brightness);
    gl.uniform1f(h('u_worn'), 1);
    for (const name of ['u_clear', 'u_berth', 'u_burn', 'u_hurt', 'u_spun']) gl.uniform1f(h(name), 0);
    gl.uniform1i(h('u_overs'), 0);
    gl.uniform1i(h('u_floods'), floods.length);
    floods.slice(0, MOST_FLOODS).forEach((f, i) => {
      gl.uniform3f(h(`u_floodAt[${i}]`), f.at[0], f.at[1], f.at[2]);
      gl.uniform4f(h(`u_floodLook[${i}]`), f.colour[0], f.colour[1], f.colour[2], f.reach);
    });
    const solid = (of: Loaded, matrix: Float32Array<ArrayBuffer>): void => {
      gl.uniformMatrix4fv(h('u_craft'), false, matrix);
      gl.bindVertexArray(of.hull);
      gl.drawArrays(gl.TRIANGLES, 0, of.model.count);
    };
    solid(this.ship, IDENTITY);
    const sc = Math.cos(spin), ss = Math.sin(spin);
    this.turned[5] = sc; this.turned[6] = ss; this.turned[9] = -ss; this.turned[10] = sc;
    if (this.spinner) {
      gl.uniform1f(h('u_spun'), 1);
      solid(this.spinner, this.turned);
      gl.uniform1f(h('u_spun'), 0);
    }
    gl.uniform1f(h('u_worn'), 0);
    if (this.pod) {
      gl.uniform1f(h('u_berth'), this.pod.model.berth ?? 0);
      for (const c of crafts) {
        gl.uniform1f(h('u_dim'), brightness * c.brightness);
        gl.uniform1f(h('u_clear'), c.clear ?? 0);
        solid(this.pod, this.place(c));
      }
    }

    gl.useProgram(this.light);
    gl.uniformMatrix4fv(this.u(this.light, 'l', 'u_eye'), false, this.eye);
    gl.uniform2f(this.u(this.light, 'l', 'u_lens'), wide / focal, 1 / focal);
    gl.uniform4f(this.u(this.light, 'l', 'u_beyond'), beyond[0], beyond[1], beyond[2], beyond[3]);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.depthMask(false);
    this.lights(this.ship, time, IDENTITY);
    if (this.spinner) this.lights(this.spinner, time, this.turned);
    if (this.pod) for (const c of crafts) this.lights(this.pod, time, this.place(c), c);
    if (this.plume) for (const c of crafts) this.burn(this.plume, c, time, at);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }
}

/** a × b, both by columns. */
function times(a: Float32Array, b: Float32Array): Float32Array<ArrayBuffer> {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return out;
}
