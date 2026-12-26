/**
 * WebGL2 shaders for the scene renderer (`scene.ts`): the mothership's hull look (ink rim, sunlit bevel, surface patterns,
 * fill light, 4-tap shadow) with every width limited in screen pixels so it holds up from 24 to 120 px per tile.
 */
import { UNITS_PER_TILE } from './math';

/** Depth is height alone: this many tiles above or below the ground fit in it. */
const DEPTH_RANGE = 64;

const PLACE = `
layout(location = 6) in vec3 i_at;     // tiles
layout(location = 7) in vec3 i_turn;   // cos, sin of the heading; scale
layout(location = 8) in vec4 i_team;   // owner colour, brightness
layout(location = 9) in float i_lights;
vec3 turned(vec3 p) { return vec3(p.x * i_turn.x - p.y * i_turn.y, p.x * i_turn.y + p.y * i_turn.x, p.z); }
vec3 world(vec3 p) { return i_at + turned(p) * (i_turn.z / ${UNITS_PER_TILE.toFixed(1)}); }`;

const PROJECT = `
uniform vec4 u_camera;  // ground point in the middle (tiles), CSS px per tile, tilt
uniform vec2 u_screen;  // CSS px
vec4 project(vec3 p) {
  vec2 q = vec2(p.x - u_camera.x, p.y - p.z * u_camera.w - u_camera.y) * u_camera.z;
  return vec4(q.x * 2.0 / u_screen.x, -q.y * 2.0 / u_screen.y, -p.z / ${DEPTH_RANGE.toFixed(1)}, 1.0);
}`;

export const MESH_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_pos;
layout(location = 1) in vec4 a_normal;
layout(location = 2) in vec4 a_edge;
layout(location = 3) in vec4 a_colour;
layout(location = 4) in float a_dist;
layout(location = 5) in vec2 a_uv;
${PLACE}
${PROJECT}
uniform mat4 u_shadow;
uniform float u_offset;   // tiles along the normal, against acne
uniform float u_pattern;  // model units per pattern unit
out vec3 v_normal;
out vec3 v_edge;
out vec4 v_colour;
out float v_dist;
out vec2 v_uv;
out vec3 v_world;
out vec3 v_shadow;
flat out vec4 v_team;
flat out int v_surface;
void main() {
  vec3 at = world(a_pos);
  vec3 normal = turned(a_normal.xyz);
  gl_Position = project(at);
  v_world = at;
  v_normal = normal;
  v_edge = turned(a_edge.xyz);
  v_colour = a_colour;
  v_dist = a_dist;
  v_uv = a_uv / u_pattern;
  v_team = i_team;
  v_surface = int(a_normal.w * 127.0 + 0.5);
  v_shadow = (u_shadow * vec4(at + normal * u_offset, 1.0)).xyz * 0.5 + 0.5;
}`;

export const MESH_FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 v_normal;
in vec3 v_edge;
in vec4 v_colour;
in float v_dist;
in vec2 v_uv;
in vec3 v_world;
in vec3 v_shadow;
flat in vec4 v_team;
flat in int v_surface;
uniform vec3 u_sun;
uniform sampler2DShadow u_shade;
uniform float u_bias;
uniform float u_day;
out vec4 o_colour;

const vec3 INK = vec3(0.055, 0.067, 0.086);
const vec3 LAMP = vec3(1.0, 0.83, 0.56);

float hash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}
float cellEdge(float x, float size) { return (0.5 - abs(fract(x / size) - 0.5)) * size; }
/** Coverage of a line of half-width w (pattern units) at distance d, where a pixel is 'per' units: never wider than a pixel. */
float line(float d, float w, float per) { return clamp(min(w / per, 0.7) - d / per + 0.5, 0.0, 1.0); }
/** 0 once a repeat of 'period' is under about 2 px, so fine patterns fade instead of shimmering. */
float fade(float period, float per) { return smoothstep(2.0, 4.0, period / per); }

void main() {
  vec3 n = normalize(v_normal);
  vec3 base = v_colour.rgb;
  // Magenta of any strength marks an owner-coloured face; the strength is its shade.
  bool owned = base.g == 0.0 && base.r == base.b && base.r > 0.0;
  if (owned) base = v_team.rgb * base.r;
  vec3 shine = base * v_colour.a;
  float ink = 0.0;
  vec2 uv = v_uv;
  vec2 per = max(vec2(length(vec2(dFdx(uv.x), dFdy(uv.x))), length(vec2(dFdx(uv.y), dFdy(uv.y)))), vec2(1e-4));

  if (v_surface == 1) {
    // Plates: staggered panels of slightly different greys, with a dark seam and the odd fastener row.
    float row = floor(uv.y / 46.0);
    float shift = hash(vec2(row, 3.0)) * 90.0;
    float wide = 62.0 + 58.0 * floor(hash(vec2(row, 9.0)) * 3.0);
    vec2 cell = vec2(floor((uv.x + shift) / wide), row);
    base *= mix(1.0, 0.9 + 0.2 * hash(cell + 17.0), fade(46.0, max(per.x, per.y)));
    float sx = cellEdge(uv.x + shift, wide), sy = cellEdge(uv.y, 46.0);
    ink = max(line(sx, 0.8, per.x) * fade(wide, per.x), line(sy, 0.8, per.y) * fade(46.0, per.y)) * 0.6;
    if (hash(cell + 5.0) > 0.8) ink = max(ink, line(cellEdge(uv.x, 7.0), 1.3, per.x) * step(9.0, min(sx, sy)) * 0.5 * fade(7.0, per.x));
  } else if (v_surface == 2) {
    // Ribs, as on the cargo pods.
    float s = cellEdge(uv.x, 14.0);
    float f = fade(14.0, per.x);
    ink = line(s, 1.3, per.x) * 0.55 * f;
    base *= mix(1.0, 1.35, line(abs(s - 4.5), 1.3, per.x) * f);
  } else if (v_surface == 3) {
    // Rows of small windows, some of them lit.
    vec2 size = vec2(13.0, 17.0);
    vec2 cell = floor(uv / size);
    vec2 in_ = abs(fract(uv / size) - 0.5) * size;
    float pane = clamp((3.6 - in_.x) / per.x + 0.5, 0.0, 1.0) * clamp((2.6 - in_.y) / per.y + 0.5, 0.0, 1.0) * fade(13.0, max(per.x, per.y));
    float lit = step(0.52, hash(cell));
    base = mix(base, INK * 1.4, pane);
    shine += LAMP * pane * lit * (0.55 + 0.45 * hash(cell + 7.0));
  } else if (v_surface == 4) {
    // Radiator fins.
    ink = line(cellEdge(uv.y, 11.0), 1.0, per.y) * 0.7 * fade(11.0, per.y);
  } else if (v_surface == 5) {
    // Hazard tape; far off it settles to the mix of its two colours.
    float along = max(per.x, per.y);
    float stripe = clamp((cellEdge(uv.x + uv.y, 26.0) - 6.5) / along + 0.5, 0.0, 1.0);
    base = mix(INK * 1.3, base, mix(0.5, stripe, fade(26.0, along)));
  } else if (v_surface == 6) {
    // Lit strips.
    float f = fade(38.0, per.x);
    ink = line(cellEdge(uv.x, 38.0), 2.0, per.x) * 0.7 * f;
    shine = LAMP * v_colour.a;
  } else if (v_surface == 7) {
    // Deck grid.
    ink = max(line(cellEdge(uv.x, 48.0), 0.8, per.x) * fade(48.0, per.x), line(cellEdge(uv.y, 48.0), 0.8, per.y) * fade(48.0, per.y)) * 0.45;
  } else if (v_surface == 8) {
    // Hoops on tanks and tubes.
    ink = line(cellEdge(uv.x, 42.0), 1.0, per.x) * 0.45 * fade(42.0, per.x);
  }

  // The rim, and the edge lit or shaded by which way it faces. 'dp' is model units per pixel; faces without a rim have a
  // constant distance far past it.
  float dp = max(length(vec2(dFdx(v_dist), dFdy(v_dist))), 1e-4);
  float dist = v_dist / dp;            // px from the face's outline
  float scale = 1.0 / dp;              // px per model unit
  float rim = clamp(1.7 * scale, 0.4, 1.15);
  float band = clamp(2.6 * scale, 0.5, 2.2);
  float bevel = clamp(band * 0.5 - abs(dist - rim - band * 0.5) + 0.5, 0.0, 1.0);
  float facing = dot(normalize(v_edge), u_sun);
  float near_ = smoothstep(0.15, 0.6, scale);
  base *= 1.0 + bevel * (facing > 0.0 ? 0.55 : -0.25) * step(0.12, abs(facing)) * mix(0.5, 1.0, near_);
  ink = max(ink, clamp(rim - dist + 0.5, 0.0, 1.0) * mix(0.55, 0.85, near_));

  float direct = max(dot(n, u_sun), 0.0);
  float sun = 0.0;
  if (direct > 0.0) {
    vec2 px = 1.0 / vec2(textureSize(u_shade, 0));
    for (int i = 0; i < 4; i++) {
      vec2 o = vec2(float(i & 1) - 0.5, float(i >> 1) - 0.5) * 1.4;
      sun += texture(u_shade, vec3(v_shadow.xy + o * px, v_shadow.z - u_bias)) * 0.25;
    }
  }
  // Fill: dim from above, gloomier low down, with a little bounce on the walls that face the viewer.
  float high = smoothstep(0.0, 1.0, v_world.z);
  vec3 fill = mix(vec3(0.27, 0.32, 0.40), vec3(0.40, 0.43, 0.49), high) * (0.8 + 0.2 * n.z) + vec3(0.14, 0.14, 0.15) * max(n.y, 0.0);
  vec3 light = fill + vec3(0.92, 0.88, 0.80) * direct * sun;
  // Night dims towards deep blue; owners' colours dim less, so friend and foe stay apart.
  vec3 night = mix(vec3(0.34, 0.41, 0.66), vec3(1.0), u_day);
  if (owned) night = mix(night, vec3(1.0), 0.3);
  vec3 c = mix(base, INK, ink) * light * night + shine * (1.0 - 0.5 * ink);
  o_colour = vec4(c * v_team.a, 1.0);
}`;

export const SHADOW_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_pos;
${PLACE}
uniform mat4 u_shadow;
void main() { gl_Position = u_shadow * vec4(world(a_pos), 1.0); }`;

export const SHADOW_FRAGMENT = `#version 300 es
precision mediump float;
void main() {}`;

/** Glows: camera-facing squares, added on top. One quad per glow in the model's own buffer, drawn once per instance. */
export const GLOW_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec3 a_at;
layout(location = 2) in vec4 a_look;   // colour, power
layout(location = 3) in float a_radius;
${PLACE}
${PROJECT}
out vec2 v_corner;
out vec4 v_look;
void main() {
  vec3 at = world(a_at);
  float r = a_radius * i_turn.z / ${UNITS_PER_TILE.toFixed(1)};
  gl_Position = project(at);
  gl_Position.xy += vec2(a_corner.x, -a_corner.y) * r * u_camera.z * 2.0 / u_screen;
  // Drawn a little nearer than it is, so the face it sits on does not cut it in half.
  gl_Position.z = -(at.z + r * 0.5) / ${DEPTH_RANGE.toFixed(1)};
  v_corner = a_corner;
  v_look = vec4(a_look.rgb, a_look.a * i_lights);
}`;

export const GLOW_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_corner;
in vec4 v_look;
uniform float u_day;
out vec4 o_colour;
void main() {
  float d = length(v_corner);
  if (d > 1.0) discard;
  float soft = (1.0 - d) * (1.0 - d);
  float core = smoothstep(0.22, 0.08, d);
  float power = v_look.a * mix(1.0, 0.7, u_day);
  vec3 c = v_look.rgb * (soft + core * 0.6) * power + vec3(core) * max(power - 0.8, 0.0);
  o_colour = vec4(c, max(max(c.r, c.g), c.b) * 0.5);
}`;
