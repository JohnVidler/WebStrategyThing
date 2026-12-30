import { FIGHTER_HALF_SPAN, FIGHTER_NOSE, FIGHTER_TAIL } from './fighter';

/** WebGL2 shaders for the mothership (`ship.ts`). Lighting is done in ship space; the sun is fixed on the screen. */

/** The most small craft that throw shadows at once. */
export const MOST_CRAFT = 8;

/** Where a ship-space point lands on the canvas: a camera looking straight down, so higher parts are larger and lean outwards. */
const PROJECT = `
uniform vec4 u_place;   // where the ship's middle is, px from the screen's; cos and sin of its heading
uniform vec4 u_view;    // screen width, height, ship scale, camera height
uniform vec2 u_roll;    // cos and sin of its roll about its long axis
uniform mat4 u_craft;   // from a small craft's own space to the ship's; the identity for the ship itself
/** Depth: even for the ship and what flies near it, squeezed together far below. */
float depth(float z) { return z > -800.0 ? -z / 1600.0 : 1.0 + 400.0 / z; }
vec4 project(vec3 p) {
  p.yz = vec2(p.y * u_roll.x - p.z * u_roll.y, p.y * u_roll.y + p.z * u_roll.x);
  vec2 q = vec2(p.x * u_place.z - p.y * u_place.w, p.x * u_place.w + p.y * u_place.z) * u_view.z + u_place.xy;
  float w = 1.0 - p.z * u_view.z / u_view.w;
  return vec4(q.x * 2.0 / u_view.x, -q.y * 2.0 / u_view.y, depth(p.z) * w, w);
}`;

/** The hull's vertex shader with its own way of placing a point on the screen (`project`, and `u_craft`). */
export const hullVertex = (project: string): string => `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_pos;
layout(location = 1) in vec4 a_normal;
layout(location = 2) in vec4 a_edge;
layout(location = 3) in vec4 a_colour;
layout(location = 4) in float a_dist;
layout(location = 5) in vec2 a_uv;
uniform mat4 u_shadow;
out vec3 v_normal;
out vec3 v_edge;
out vec4 v_colour;
out float v_dist;
out vec2 v_uv;
out vec3 v_pos;
out vec3 v_shadow;
out vec3 v_at;
flat out int v_surface;
${project}
void main() {
  vec3 at = (u_craft * vec4(a_pos, 1.0)).xyz;
  vec3 normal = mat3(u_craft) * a_normal.xyz;
  gl_Position = project(at);
  v_at = at;
  v_normal = normal;
  v_edge = mat3(u_craft) * a_edge.xyz;
  v_colour = a_colour;
  v_dist = a_dist;
  v_uv = a_uv;
  v_pos = a_pos;
  v_surface = int(a_normal.w * 127.0 + 0.5);
  v_shadow = (u_shadow * vec4(at + normal * 2.0, 1.0)).xyz * 0.5 + 0.5;
}`;

export const HULL_VERTEX = hullVertex(PROJECT);

/** The hull's paint and light. `declare` adds uniforms and functions, `first` code before anything is worked out, `more` code that may add to `light` (`n`, `base`, `v_at` are known). `dress` may change `n`, `base` and `ink` once the surface is painted, `fine` narrows the dark rims (1 as on the menu), and `develop` has the last word on the colour `c`. */
export const hullFragment = ({ declare = '', first = '', more = '', dress = '', fine = 1, develop = '' } = {}): string => `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 v_normal;
in vec3 v_edge;
in vec4 v_colour;
in float v_dist;
in vec2 v_uv;
in vec3 v_pos;
in vec3 v_shadow;
in vec3 v_at;
flat in int v_surface;
uniform vec3 u_sun;     // towards the sun, ship space
uniform sampler2DShadow u_shade;
uniform float u_dim;    // brightness of the whole ship
uniform float u_worn;   // 1: grime, scorch marks and odd plates
uniform float u_clear;  // 0..1: how far a craft has got out of the ship's own shadow
uniform float u_berth;  // added to a craft's own height when judging how deep in the gloom it sits
uniform float u_burn;   // the main engines' light on the stern: 0 for anything but the ship
uniform float u_hurt;   // 1: the burns of a damaged pod, placed by its own shape
uniform float u_spun;   // 1 for a part that turns about the long axis: its height is where it is now
uniform int u_overs;    // small craft that may throw a shadow on this: where they are (ship space) and their course
uniform vec4 u_over[${MOST_CRAFT}];
out vec4 o_colour;

const vec3 INK = vec3(0.055, 0.067, 0.086);
const vec3 LAMP = vec3(1.0, 0.83, 0.56);

float hash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f *= f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}
/** 1 on a line of half-width w where d is 0, softened over a screen pixel. */
float line(float d, float w) {
  float f = fwidth(d) + 1e-4;
  return 1.0 - smoothstep(w - f * 0.5, w + f, d);
}
float cellEdge(float x, float size) { return (0.5 - abs(fract(x / size) - 0.5)) * size; }
${declare}
void main() {
${first}  vec3 n = normalize(v_normal);
  vec3 base = v_colour.rgb;
  vec3 shine = base * v_colour.a;
  float ink = 0.0;
  vec2 uv = v_uv;

  if (v_surface == 1) {
    // Hull plates: staggered panels of slightly different greys, with a dark seam and the odd fastener row.
    float row = floor(uv.y / 46.0);
    float shift = hash(vec2(row, 3.0)) * 90.0;
    float wide = 62.0 + 58.0 * floor(hash(vec2(row, 9.0)) * 3.0);
    vec2 cell = vec2(floor((uv.x + shift) / wide), row);
    base *= 0.9 + 0.2 * hash(cell + 17.0);
    float seam = min(cellEdge(uv.x + shift, wide), cellEdge(uv.y, 46.0));
    ink = line(seam, 0.7) * 0.6;
    if (hash(cell + 5.0) > 0.8) ink = max(ink, line(cellEdge(uv.x, 7.0), 1.3) * step(9.0, seam) * 0.5);
    // Plates that have been replaced (bare metal, primer) or are off for good, with the frames showing.
    float odd = hash(cell + 41.0) * u_worn;
    if (odd > 0.985) {
      base = mix(INK * 0.7, base * 0.8, line(min(cellEdge(uv.x, 24.0), cellEdge(uv.y, 23.0)), 2.2));
    } else if (odd > 0.96) base = mix(base, vec3(0.40, 0.25, 0.19), 0.6);
    else if (odd > 0.925) base = mix(base, vec3(0.60, 0.64, 0.68), 0.45);
  } else if (v_surface == 2) {
    // Corrugation: alternate dark and light ribs, as on the cargo pods.
    float s = cellEdge(uv.x, 14.0);
    ink = line(s, 1.2) * 0.55;
    base *= mix(1.0, 1.35, line(abs(s - 4.5), 1.2));
  } else if (v_surface == 3) {
    // Crew decks: rows of small windows, some of them dark.
    vec2 size = vec2(13.0, 17.0);
    vec2 cell = floor(uv / size);
    vec2 in_ = abs(fract(uv / size) - 0.5) * size;
    float pane = line(in_.x, 3.6) * line(in_.y, 2.6);
    float lit = step(0.52, hash(cell)) * step(0.3, hash(floor(cell / vec2(7.0, 1.0)) + 31.0));
    float clear_ = step(11.0, v_dist);
    base = mix(base, INK * 1.4, pane * clear_);
    shine += LAMP * pane * lit * clear_ * (0.55 + 0.45 * hash(cell + 7.0));
  } else if (v_surface == 4) {
    // Radiator: fine fins across, hottest next to the hull.
    ink = line(cellEdge(uv.y, 11.0), 0.9) * 0.7;
    float heat = clamp(1.0 - (abs(uv.y) - 392.0) / 330.0, 0.0, 1.0);
    shine = vec3(0.95, 0.32, 0.12) * heat * heat * 0.6;
  } else if (v_surface == 5) {
    // Hazard tape.
    float stripe = cellEdge(uv.x + uv.y, 26.0) - 6.5;
    base = mix(INK * 1.3, base, smoothstep(-0.7, 0.7, stripe / (fwidth(stripe) + 0.4)));
  } else if (v_surface == 6) {
    // The lit inside of a hangar: strip lamps between frames, brightest at the top.
    float s = cellEdge(uv.x, 38.0);
    ink = line(s, 2.0) * 0.7;
    float up = smoothstep(-120.0, 40.0, uv.y);
    shine = LAMP * (0.18 + 0.5 * up) * v_colour.a * 1.4 + LAMP * line(abs(uv.y - 22.0), 3.0) * step(5.0, s);
  } else if (v_surface == 7) {
    // Landing deck: a grid, a centre line and lane lamps.
    ink = line(min(cellEdge(uv.x, 48.0), cellEdge(uv.y, 48.0)), 0.6) * 0.45;
    float lane = min(abs(abs(uv.y) - 106.0), abs(abs(uv.y) - 512.0));
    float dash = step(9.0, cellEdge(uv.x, 34.0));
    base = mix(base, vec3(0.79, 0.64, 0.17), line(lane, 1.6) * dash);
    shine = LAMP * v_colour.a * 0.6;
  } else if (v_surface == 8) {
    // Tanks and engine bells: hoops.
    ink = line(cellEdge(uv.x, 42.0), 0.8) * 0.45;
  }

  if (u_worn > 0.5 && (v_surface == 1 || v_surface == 3 || v_surface == 5 || v_surface == 7 || v_surface == 8)) {
    // Grime in broad patches, streaks along the hull, soot towards the engines, and paint rubbed off along the edges.
    base *= mix(1.08, 0.70, smoothstep(0.35, 0.8, noise(uv / 170.0) * 0.6 + noise(uv / 43.0) * 0.4));
    base *= 1.0 - 0.28 * smoothstep(0.6, 0.9, noise(vec2(uv.x / 150.0, uv.y / 8.0)));
    base *= 1.0 - 0.35 * smoothstep(-2700.0, -3190.0, v_pos.x);
    base = mix(base, vec3(0.52, 0.55, 0.59), 0.6 * line(v_dist, 5.0) * smoothstep(0.6, 0.72, noise(uv / 10.0)));
    // Scorch marks: at most one to a square, so only one has to be looked at.
    vec2 id = floor(uv / 300.0);
    if (hash(id + 3.7) > 0.62) {
      vec2 d = uv - (id + 0.3 + 0.4 * vec2(hash(id + 11.0), hash(id + 23.0))) * 300.0;
      float r = length(d) / (16.0 + 62.0 * hash(id + 37.0) * hash(id + 53.0)) * (0.7 + 0.6 * noise(d / 9.0 + id));
      base = mix(base, INK * 0.9, 0.85 * (1.0 - smoothstep(0.25, 1.0, r)));
      base = mix(base, vec3(0.50, 0.50, 0.50), 0.7 * line(abs(r - 0.24), 0.05));
      shine *= smoothstep(0.3, 0.8, r);
    }
  }

  if (u_hurt > 0.5) {
    // Soot in soft, ragged clouds round the hole, one end and one side, browned at the edges. It hides the paint, not what glows.
    float ragged = noise(v_pos.xy / 13.0) * 0.55 + noise((v_pos.xy + v_pos.z) / 4.5) * 0.3;
    float burnt = 0.0;
    burnt = max(burnt, 1.0 - length((v_pos.xy - vec2(8.0, 0.0)) / vec2(70.0, 52.0)));
    burnt = max(burnt, 1.0 - length((v_pos.xy - vec2(-88.0, -40.0)) / vec2(66.0, 46.0)));
    burnt = max(burnt, 1.0 - length((v_pos.xy - vec2(108.0, 52.0)) / vec2(52.0, 46.0)));
    // The plate torn up round the hole, above the roof, stays bright where it was ripped.
    float torn = 1.0 - 0.85 * smoothstep(54.0, 57.0, v_pos.z);
    float soot = smoothstep(0.12, 0.62, burnt + ragged - 0.42) * torn;
    base = mix(base, vec3(0.30, 0.19, 0.12), smoothstep(0.0, 0.25, burnt + ragged - 0.42) * 0.6 * torn);
    base = mix(base, INK * 0.8, soot * 0.9);
  }

${dress}  // The rim, and the plate's edge lit or shaded by which way it faces: the units' own look.
  vec3 edge = normalize(v_edge);
  float facing = dot(edge, u_sun);
  float bevel = line(abs(v_dist - ${(3.2 * fine).toFixed(2)}), ${(1.6 * fine).toFixed(2)});
  base *= 1.0 + bevel * (facing > 0.0 ? 0.55 : -0.28) * step(0.12, abs(facing));
  ink = max(ink, line(v_dist, ${(1.3 * fine).toFixed(2)}) * 0.85);

  float direct = max(dot(n, u_sun), 0.0);
  vec2 px = 1.0 / vec2(textureSize(u_shade, 0));
  float sun = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(float(i & 1) - 0.5, float(i >> 1) - 0.5) * 1.6;
    sun += texture(u_shade, vec3(v_shadow.xy + o * px, v_shadow.z - 0.0012)) * 0.25;
  }
  sun = mix(sun, 1.0, u_clear);
  // Craft overhead: follow the sunlight up to each one's height and see whether it passes through its outline (a delta).
  for (int i = 0; i < u_overs; i++) {
    float up = (u_over[i].z - v_at.z) / u_sun.z;
    if (up <= 0.0) continue;
    vec2 d = v_at.xy + u_sun.xy * up - u_over[i].xy;
    float c = cos(u_over[i].w), s = sin(u_over[i].w);
    d = vec2(d.x * c + d.y * s, d.y * c - d.x * s);
    float wide = (${FIGHTER_NOSE.toFixed(1)} - d.x) * ${(FIGHTER_HALF_SPAN / (FIGHTER_NOSE - FIGHTER_TAIL)).toFixed(3)};
    float inside = min(wide - abs(d.y), d.x - ${FIGHTER_TAIL.toFixed(1)});
    float soft = 2.0 + up * 0.006;
    sun *= 1.0 - 0.9 * smoothstep(-soft, soft, inside);
  }
  // Fill light: dim from above, with a little blue bounced up off the planet onto the sides; lower parts sit in more gloom.
  float height_ = smoothstep(-190.0, 160.0, mix(v_pos.z + u_berth, v_at.z, u_spun));
  vec3 fill = mix(vec3(0.20, 0.25, 0.32), vec3(0.38, 0.41, 0.46), height_) * (0.75 + 0.25 * n.z);
  vec3 light = fill + vec3(0.92, 0.88, 0.80) * direct * sun;
${more}  vec3 c = mix(base, INK, ink) * light + shine;
${develop}  // The torch lights whatever faces astern at this end of the ship, and catches the rest of the drive section.
  float aft_ = smoothstep(-2450.0, -3200.0, v_pos.x);
  vec3 torch = vec3(0.24, 0.50, 1.0) * aft_ * (0.12 + 0.75 * max(-n.x, 0.0)) * u_burn;
  o_colour = vec4(c * u_dim + torch, 1.0);
}`;

export const HULL_FRAGMENT = hullFragment();

export const SHADOW_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_pos;
uniform mat4 u_shadow;
void main() { gl_Position = u_shadow * vec4(a_pos, 1.0); }`;

export const SHADOW_FRAGMENT = `#version 300 es
precision mediump float;
void main() {}`;

/** Lights are camera-facing squares, one instance each, added on top of the picture. */
export const LIGHT_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec3 a_at;
layout(location = 2) in vec4 a_look;   // colour, power
layout(location = 3) in vec4 a_size;   // radius, stretch, which way it points, kind (1: a drive's torch, 2: a lift flame)
out vec2 v_corner;
out vec4 v_look;
flat out int v_plume;
${PROJECT}
void main() {
  // A stretched light reaches astern from its point (an engine's plume).
  float stretch = a_size.y;
  if (a_size.w > 1.5) {
    // A lift flame: a ribbon from the bell to a point below it in the pod's own space, turned to face the camera.
    vec4 head = project((u_craft * vec4(a_at, 1.0)).xyz);
    vec4 tail = project((u_craft * vec4(a_at - vec3(0.0, 0.0, a_size.x * stretch), 1.0)).xyz);
    vec2 along = (tail.xy / tail.w - head.xy / head.w) * u_view.xy * 0.5;
    vec2 side = length(along) > 0.01 ? normalize(vec2(-along.y, along.x)) : vec2(1.0, 0.0);
    float s = a_corner.x * 0.5 + 0.5;
    gl_Position = mix(head, tail, s);
    gl_Position.xy += side * a_corner.y * a_size.x * u_view.z * 2.0 / u_view.xy;
    v_corner = vec2(-s, a_corner.y);
    v_look = a_look;
    v_plume = 3;
    return;
  }
  vec2 corner = stretch > 1.0 ? vec2(a_corner.x * 0.5 - 0.5, a_corner.y) : a_corner;
  vec2 off = corner * a_size.x * vec2(max(1.0, stretch), 1.0);
  off = vec2(off.x * cos(a_size.z) - off.y * sin(a_size.z), off.x * sin(a_size.z) + off.y * cos(a_size.z));
  vec3 mid = (u_craft * vec4(a_at, 1.0)).xyz;
  gl_Position = project((u_craft * vec4(a_at + vec3(off, 0.0), 1.0)).xyz);
  gl_Position.z = depth(mid.y * u_roll.y + mid.z * u_roll.x + 18.0) * gl_Position.w;
  v_corner = corner;
  v_look = a_look;
  v_plume = a_size.w > 0.5 ? 2 : stretch > 1.0 ? 1 : 0;
}`;

export const LIGHT_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_corner;
in vec4 v_look;
flat in int v_plume;
uniform float u_time;
out vec4 o_colour;
void main() {
  if (v_plume == 3) {
    // A lift flame: orange, hottest at the bell, opening out a little and breaking up towards its end.
    float far = -v_corner.x;
    float y = v_corner.y;
    float flow = 1.0 + 0.2 * sin(far * 34.0 - u_time * 23.0 + abs(y) * 4.0) * sin(far * 13.0 - u_time * 15.0);
    float body = (1.0 - smoothstep(0.2, 1.0, abs(y) / (0.55 + 0.45 * far))) * pow(1.0 - far, 1.6);
    float core = exp(-y * y * 14.0) * exp(-far * 4.0);
    vec3 e = (v_look.rgb * body * 1.1 * flow + vec3(1.0, 0.9, 0.7) * core) * v_look.a * smoothstep(0.0, 0.05, far);
    o_colour = vec4(e, max(max(e.r, e.g), e.b) * 0.7);
    return;
  }
  if (v_plume == 2) {
    // A torch drive: a wide blue sheath that opens out into the vacuum, a white-hot core, and shock diamonds in its throat.
    float far = -v_corner.x;
    float y = v_corner.y;
    float sheath = (1.0 - smoothstep(0.15, 1.0, abs(y) / mix(0.58, 1.0, sqrt(far)))) * pow(1.0 - far, 1.7);
    float across = y / (0.40 - 0.22 * far);
    float core = exp(-across * across * 1.8) * exp(-far * 2.4) * (1.0 - far);
    // Shock diamonds: soft lozenges down the axis, each closer to the last and fainter.
    float cell = abs(fract(far * 19.0 - far * far * 16.0 - 0.15) - 0.5) * 2.0;
    float knot = smoothstep(0.0, 0.85, 1.0 - cell * 1.25 - abs(y) / 0.24) * exp(-far * 6.0);
    // Ripples running astern: a shimmer in its strength, never a flash.
    float flow = 1.0 + 0.13 * sin(far * 83.0 - u_time * 17.0 + abs(y) * 6.0) * sin(far * 31.0 - u_time * 11.0);
    vec3 e = (vec3(0.20, 0.38, 1.0) * sheath * 0.62 + v_look.rgb * core * 0.95 * flow + vec3(core * core * 0.45 + knot * 1.1)) * v_look.a;
    e *= smoothstep(0.0, 0.025, far) * mix(1.0, flow, sheath);
    o_colour = vec4(e, max(max(e.r, e.g), e.b) * 0.5);
    return;
  }
  if (v_plume == 1) {
    // An engine's exhaust: full width at the mouth of the bell, narrowing and fading astern, white-hot down the middle.
    float far = -v_corner.x;
    float across = abs(v_corner.y) / (1.0 - 0.55 * far);
    float body = (1.0 - smoothstep(0.35, 1.0, across)) * (1.0 - far) * (1.0 - far);
    float hot = (1.0 - smoothstep(0.0, 0.6, across)) * exp(-far * 5.0);
    vec3 e = (v_look.rgb * body * 0.75 + vec3(hot)) * v_look.a * smoothstep(0.0, 0.07, far + 0.02 * (1.0 - across * across));
    o_colour = vec4(e, max(max(e.r, e.g), e.b) * 0.5);
    return;
  }
  float d = length(v_corner);
  if (d > 1.0) discard;
  float soft = (1.0 - d) * (1.0 - d);
  float core = smoothstep(0.1, 0.03, d);
  vec3 c = v_look.rgb * soft * v_look.a + vec3(core) * v_look.a * step(1.0, v_look.a);
  // Added over the picture: alpha grows a little too, so a light also shows over the planet beyond the hull.
  o_colour = vec4(c, max(max(c.r, c.g), c.b) * 0.5);
}`;
