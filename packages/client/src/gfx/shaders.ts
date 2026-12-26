/**
 * WebGL2 shaders for the scene renderer (`scene.ts`): the mothership's hull look (ink rim, sunlit bevel, surface patterns,
 * fill light, 4-tap shadow) with every width limited in screen pixels so it holds up from 24 to 120 px per tile.
 */
import { UNITS_PER_TILE } from './math';

/** Depth is height alone: this many tiles above or below the ground fit in it. */
const DEPTH_RANGE = 64;

/**
 * The instances are read from a float texture, four texels each (`packInstances`): the run of one model starts at `u_base`.
 * `place()` must be the first thing a vertex shader does.
 */
export const DATA_WIDTH = 1024;

const PLACE = `
uniform highp sampler2D u_data;
uniform int u_base;
vec3 i_at;       // tiles
vec3 i_turn;     // cos, sin of the heading; scale
vec4 i_team;     // owner colour, brightness
vec3 i_wear;     // how strongly its glows burn, damage, seed
vec2 i_built;    // share built (1 all), the height it is a share of (tiles; 0 the model's own)
float i_pattern; // model units per pattern unit
float i_top;     // the model's own height, model units
void place() {
  int at = (u_base + gl_InstanceID) * 4;
  ivec2 p = ivec2(at % ${DATA_WIDTH}, at / ${DATA_WIDTH});
  vec4 a = texelFetch(u_data, p, 0);
  vec4 b = texelFetch(u_data, p + ivec2(1, 0), 0);
  vec4 c = texelFetch(u_data, p + ivec2(2, 0), 0);
  vec4 d = texelFetch(u_data, p + ivec2(3, 0), 0);
  i_at = a.xyz;
  i_turn = vec3(a.w, b.xy);
  int team = int(b.z + 0.5);
  i_team = vec4(vec3(float(team >> 16), float((team >> 8) & 255), float(team & 255)) / 255.0, b.w);
  i_wear = vec3(c.x, c.w, d.x);
  i_pattern = c.y;
  i_top = c.z;
  i_built = d.yz;
}
/** Nothing above this height (tiles) is there yet. */
float cut() { return i_built.x >= 1.0 ? 1e4 : i_built.y > 0.0 ? i_built.x * i_built.y : i_at.z + i_built.x * i_top * i_turn.z / ${UNITS_PER_TILE.toFixed(1)}; }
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
out vec3 v_normal;
out vec3 v_edge;
out vec4 v_colour;
out float v_dist;
out vec2 v_uv;
out vec3 v_world;
out vec3 v_shadow;
flat out vec4 v_team;
flat out int v_surface;
out vec3 v_model;          // model units: wear stays put on the model
flat out vec2 v_damage;    // damage, seed
flat out float v_cut;
void main() {
  place();
  vec3 at = world(a_pos);
  vec3 normal = turned(a_normal.xyz);
  gl_Position = project(at);
  v_world = at;
  v_normal = normal;
  v_edge = turned(a_edge.xyz);
  v_colour = a_colour;
  v_dist = a_dist;
  v_uv = a_uv / i_pattern;
  v_team = i_team;
  v_model = a_pos;
  v_damage = i_wear.yz;
  v_cut = cut();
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
in vec3 v_model;
flat in vec2 v_damage;
flat in float v_cut;
uniform float u_above;    // only what is higher than this is drawn, tiles
uniform vec3 u_sun;
uniform sampler2DShadow u_shade;
uniform float u_bias;
uniform float u_day;
uniform float u_time;     // seconds, for liquids; 0 holds them still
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

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}
/** Cells round scattered points: the distance to the border (roughly), and a number for the cell. */
vec2 cells(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float a = 8.0, b = 8.0, id = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(float(x), float(y));
      float h = hash(i + o);
      float d = length(o + vec2(h, hash(i + o + 19.7)) * 0.8 + 0.1 - f);
      if (d < a) { b = a; a = d; id = h; } else if (d < b) b = d;
    }
  }
  return vec2(b - a, id);
}

/** A scattering of small round stones and pits: +1 on a pale one, -1 on a dark one, one chance in ten of each per cell. */
float grit(vec2 p, float per, float px) {
  vec2 q = p * per, i = floor(q);
  float h = hash(i);
  if (h > 0.1 && h < 0.9) return 0.0;
  float r = (0.1 + 0.18 * hash(i + 3.1)) / per;
  float d = length(fract(q) - 0.3 - 0.4 * vec2(hash(i + 7.0), hash(i + 11.0))) / per;
  return (h > 0.5 ? 1.0 : -1.0) * clamp((r - d) / px + 0.5, 0.0, 1.0) * fade(2.0 * r, px * 0.5);
}

/** Where raised slabs of crust lie, 0 or 1 with a narrow edge. */
float slabs(vec2 p) {
  vec2 c = cells(p * 2.3 + noise(p * 3.1) * 0.35);
  return smoothstep(0.525, 0.55, noise(p * 1.05 + 60.0) * 0.6 + c.y * 0.4) * smoothstep(0.015, 0.11, c.x);
}

/**
 * The crust round matter crystals: 'u' is how thick it is (0 to 1), 'v' how much life is left in it. Raised slabs, lit on the
 * side towards the sun, lie in a thinner bed of grit that lets the ground through here and there.
 */
void mineral(vec2 p, float px, inout vec3 base, inout vec3 shine, out float alpha) {
  float thick = v_uv.x, life = v_uv.y;
  vec2 q = p + vec2(noise(p * 1.7), noise(p * 1.7 + 23.0)) * 0.55;
  vec2 plate = cells(q * 2.1);
  float some = smoothstep(0.0, 0.2, thick);
  // Ragged edges: the noise counts for nothing where there is nothing.
  float cover = thick + ((noise(p * 1.4 + 9.0) - 0.5) * 0.6 + (noise(p * 4.5) - 0.5) * 0.3 + (plate.y - 0.5) * 0.2) * some;
  float bed = smoothstep(0.3, 0.66, cover);
  float patchy = noise(p * 0.75 + 17.0) * 0.65 + noise(p * 2.0) * 0.35;
  float here = smoothstep(0.42, 0.75, cover);
  float slab = slabs(p) * here;
  vec2 to = u_sun.xy * 0.085;
  float sunward = slabs(p + to), away = slabs(p - to);
  float vital = smoothstep(0.0, 0.55, life);
  vec3 bedColour = mix(vec3(0.175, 0.170, 0.165), vec3(0.095, 0.185, 0.185), vital) * (0.75 + 0.5 * patchy);
  vec3 slabColour = mix(vec3(0.245, 0.235, 0.220) * (0.85 + 0.3 * plate.y), mix(vec3(0.125, 0.255, 0.235), vec3(0.180, 0.335, 0.290), plate.y), vital);
  slabColour *= 0.86 + 0.28 * noise(p * 0.55 + 3.0);
  base = mix(bedColour, slabColour, slab);
  // Relief: a pale lip towards the sun, a dark face away from it, and its shadow on the bed beyond.
  float lip = slab * (1.0 - sunward), face = slab * (1.0 - away), drop = (1.0 - slab) * sunward * here;
  base *= 1.0 + 0.34 * lip - 0.24 * face - 0.26 * drop;
  base *= 1.0 - 0.3 * line(plate.x / 4.2, 0.013, px) * bed;
  float speck = grit(p, 7.0, px);
  base *= 1.0 + speck * 0.3 * mix(0.4, 1.0, vital);
  vec3 green = vec3(0.30, 0.86, 0.64);
  // A few seams, lips and specks are lit from within.
  float veins = line(plate.x / 4.2, 0.014, px) * (1.0 - slab) * smoothstep(0.55, 0.8, noise(p * 1.1 + 4.0));
  float lit = veins * 0.34 + lip * 0.07 + max(speck, 0.0) * 0.22 + 0.02 * bed;
  shine = green * lit * vital * smoothstep(0.2, 0.8, thick);
  // Loose flecks beyond the edge of the crust.
  float fleck = max(grit(p + 0.37, 4.5, px), 0.0) * smoothstep(0.08, 0.3, thick);
  alpha = bed * (0.55 + 0.33 * smoothstep(0.3, 0.7, patchy));
  alpha = max(max(alpha, slab * 0.95), max(0.45 * smoothstep(0.04, 0.55, cover), fleck * 0.75));
  alpha = max(alpha, drop * 0.8);
  base = mix(base, mix(vec3(0.34, 0.33, 0.32), vec3(0.24, 0.52, 0.42), vital), fleck * (1.0 - bed));
}

/** Ground, stone and liquids, drawn from the world position (tiles) so nothing repeats per cell or breaks between chunks. */
void terrain(inout vec3 base, inout vec3 shine, inout float alpha) {
  vec2 p = v_world.xy;
  float px = max(length(fwidth(v_world)) * 0.7, 1e-3);  // tiles to a pixel
  if (v_surface == 9) {
    // Ground: broad patches, loose slabs with broken seams, grit; the map grid every 8 tiles.
    vec2 q = p + vec2(noise(p * 1.3), noise(p * 1.3 + 31.0)) * 0.5;
    vec2 slab = cells(q * 0.55);
    float broad = noise(p * 0.22) * 0.65 + noise(p * 0.8 + 7.0) * 0.35;
    base *= 0.86 + 0.28 * broad + (slab.y - 0.5) * 0.09;
    base += vec3(0.010, 0.004, -0.004) * smoothstep(0.52, 0.75, noise(p * 0.13 + 50.0));
    base *= 1.0 - 0.24 * line(slab.x / 1.1, 0.012, px) * smoothstep(0.45, 0.75, noise(p * 0.9 + 3.0));
    float speck = grit(p, 8.0, px);
    base *= 1.0 + max(speck, 0.0) * 0.22 + min(speck, 0.0) * 0.22;
    vec2 g = vec2(cellEdge(p.x, 8.0), cellEdge(p.y, 8.0));
    base = mix(base, vec3(0.200, 0.243, 0.302), 0.6 * line(min(g.x, g.y), 0.02, px));
  } else if (v_surface == 10) {
    // Rock from above: long slanting slabs of weathered stone, a few of their joints open.
    vec2 q = p + vec2(noise(p * 1.9), noise(p * 1.9 + 13.0)) * 0.25;
    vec2 slab = cells(vec2(q.x * 0.8 + q.y * 0.35, q.y * 1.9 - q.x * 0.55));
    base *= 0.93 + 0.14 * slab.y;
    base *= 0.82 + 0.24 * noise(p * 0.9) + 0.12 * noise(p * 4.0);
    float open_ = smoothstep(0.52, 0.7, noise(p * 1.3 + 5.0));
    base *= 1.0 - 0.38 * line(slab.x / 2.6, 0.013, px) * open_;
    base *= 1.0 + 0.2 * line(abs(slab.x / 2.6 - 0.033), 0.011, px) * open_ * fade(0.1, px);
    float speck = grit(p, 6.0, px);
    base *= 1.0 + speck * 0.13;
  } else if (v_surface == 11) {
    // Rock faces: uneven strata and upright splits; black towards the bottom of a chasm.
    float along = p.x + p.y * 0.83;
    float z = v_world.z + noise(vec2(along * 2.3, 0.5)) * 0.14;
    float band = floor(z / 0.17);
    base *= 0.84 + 0.36 * hash(vec2(band, 5.0));
    base *= 1.0 - 0.45 * line(cellEdge(z, 0.17), 0.012, px) * fade(0.17, px);
    float split = along * 3.1 + noise(vec2(along * 5.0, v_world.z * 4.0)) * 0.8;
    base *= 1.0 - 0.4 * line(cellEdge(split, 1.0) / 3.1, 0.012, px) * step(0.45, hash(vec2(floor(split + 0.5), band))) * fade(0.2, px);
    base *= mix(1.0, 0.06, smoothstep(-0.14, -0.78, v_world.z));
  } else if (v_surface == 12) {
    // Water: steps of colour by depth, slow streaks, foam against the shore.
    float wob = noise(p * 1.7 + vec2(u_time * 0.12, 0.0));
    float deep = clamp((v_uv.x - 1.0 + (wob - 0.5) * 0.9) / 3.6, 0.0, 1.0);
    float tier = floor(deep * 4.0 + 0.5) / 4.0;
    base = mix(vec3(0.184, 0.541, 0.608), vec3(0.059, 0.196, 0.376), tier);
    float ripple = noise(vec2(p.x * 2.2 + u_time * 0.3, p.y * 7.0 + noise(p * 1.4) * 2.5));
    base *= 1.0 + 0.2 * smoothstep(0.72, 0.86, ripple) - 0.08 * smoothstep(0.3, 0.15, ripple);
    float shore = v_uv.y + (noise(p * 6.0 + u_time * 0.4) - 0.5) * 0.35;
    float foam = smoothstep(0.82, 0.92, shore) + 0.45 * smoothstep(0.1, 0.0, abs(shore - 0.6)) * step(0.5, noise(p * 3.0));
    base = mix(base, vec3(0.70, 0.88, 0.88), clamp(foam, 0.0, 1.0) * 0.8);
    shine = base * 0.14;
    base *= 0.86;
  } else if (v_surface == 13) {
    // Lava: a dark crust in plates, glowing between them, open in the middle.
    vec2 q = p + vec2(noise(p * 2.0 + u_time * 0.05), noise(p * 2.0 + 9.0)) * 0.45;
    vec2 plate = cells(q * 1.7);
    float core = smoothstep(5.9, 7.6, v_uv.x + (noise(p * 1.6) - 0.5) * 1.6);
    float crack = smoothstep(0.2 + 0.2 * core, 0.02, plate.x);
    vec3 crust = vec3(0.20, 0.075, 0.055) * (0.75 + 0.5 * plate.y);
    vec3 hot = mix(vec3(0.86, 0.24, 0.04), vec3(1.0, 0.62, 0.16), core * (0.5 + 0.5 * noise(p * 4.0)));
    float heat = max(crack, core * smoothstep(0.55, 0.75, noise(p * 2.6 + u_time * 0.1)));
    heat = max(heat, smoothstep(0.86, 0.95, v_uv.y + (noise(p * 7.0) - 0.5) * 0.3) * 0.7);
    base = crust * (1.0 - heat);
    shine = hot * heat;
  } else if (v_surface == 15) {
    mineral(p, px, base, shine, alpha);
  } else {
    // The bottom of a chasm: nothing but a few faint ledges far down.
    base *= 0.6 + 0.5 * step(0.75, noise(p * 2.3));
  }
}

float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 q = i.xy + i.z * vec2(37.0, 17.0);
  float a = mix(mix(hash(q), hash(q + vec2(1.0, 0.0)), f.x), mix(hash(q + vec2(0.0, 1.0)), hash(q + vec2(1.0, 1.0)), f.x), f.y);
  q += vec2(37.0, 17.0);
  float b = mix(mix(hash(q), hash(q + vec2(1.0, 0.0)), f.x), mix(hash(q + vec2(0.0, 1.0)), hash(q + vec2(1.0, 1.0)), f.x), f.y);
  return mix(a, b, f.z);
}

/**
 * Damage laid over any model by its own model-space position: chips and scratches from 0.1, soot, scorch marks and burnt-off
 * owner colour by 0.5, charred with a few glowing cracks near 1. 'edge' is model units from the face's outline.
 */
void wear(inout vec3 base, inout vec3 shine, inout bool owned, float edge) {
  float d = clamp(v_damage.x, 0.0, 1.0);
  vec3 p = v_model + fract(v_damage.y * vec3(0.1317, 0.7331, 0.4213)) * 613.0;
  float px = max(length(fwidth(v_model)) * 0.7, 1e-3);  // model units to a pixel
  float fine = 1.0 - smoothstep(2.6, 4.4, px);          // fine marks go when they would only be noise
  float clean = smoothstep(0.11, 0.17, max(base.r, max(base.g, base.b)));  // none on what is nearly black: an empty mount stays clean
  const vec3 METAL = vec3(0.56, 0.57, 0.58), PRIMER = vec3(0.56, 0.47, 0.33), SOOT = vec3(0.070, 0.060, 0.055);
  float broad = noise3(p / 27.0), mid = noise3(p / 12.0 + 41.0), small = noise3(p / 5.0 + 83.0);

  // Owner colour burnt off in places: primer, bare metal in the middle of the worst. Never more than about a third: it must still tell friend from foe.
  if (owned) {
    float m = mix(noise3(p / 19.0 + 7.0), small, 0.22);
    float t = 0.90 - 0.30 * smoothstep(0.12, 0.75, d);
    float gone = smoothstep(t, t + 0.04, m);
    base = mix(base, mix(PRIMER, METAL * 0.8, smoothstep(t + 0.11, t + 0.14, m)), gone);
    if (gone > 0.5) owned = false;
  }
  // Chips along the edges, and scratches.
  float chip = step(edge, 8.0 * smoothstep(0.02, 0.4, d)) * smoothstep(0.47, 0.53, small) * smoothstep(0.05, 0.15, d);
  float along = noise3(vec3((p.x + p.y * 0.6) / 16.0, (p.y - p.x * 0.6) / 2.4, p.z / 2.4));
  float scratch = smoothstep(0.68, 0.73, along) * smoothstep(0.36, 0.52, mid) * smoothstep(0.08, 0.22, d);
  base = mix(base, METAL, max(chip, scratch * 0.75) * fine * clean);

  // Soot in patches, more of it and darker with damage; owner colour takes it less.
  float soot = smoothstep(0.0, 0.2, mix(broad, mid, 0.35) + (small - 0.5) * 0.22 - (0.82 - 0.50 * d)) * smoothstep(0.12, 0.35, d);
  base = mix(base, SOOT, soot * (owned ? 0.28 : 0.85));
  // Scorch marks: black round a bright core of burnt-clean metal.
  float hit = noise3(p / 21.0 + 131.0) + (small - 0.5) * 0.12;
  float t = 0.82 - 0.14 * d;
  float scorch = smoothstep(t - 0.09, t, hit) * smoothstep(0.25, 0.45, d);
  float core = smoothstep(t + 0.04, t + 0.075, hit) * smoothstep(0.25, 0.45, d);
  base = mix(base, SOOT * 0.6, scorch * (owned ? 0.5 : 0.9));
  base = mix(base, vec3(0.74, 0.69, 0.60), core * 0.9 * clean);

  // Near the end: charred all over, lamps dying, thin hot cracks.
  float burnt = smoothstep(0.68, 1.0, d);
  base = mix(base, SOOT * (0.7 + 1.6 * mid), burnt * (owned ? 0.30 : 0.74));
  shine *= 1.0 - 0.9 * smoothstep(0.55, 0.95, d);
  float seam = noise3(p / 17.0 + 211.0);
  float w = max(fwidth(seam), 0.012);
  float crack = (1.0 - smoothstep(w * 0.4, w * 1.3, abs(seam - 0.5))) * smoothstep(0.56, 0.68, noise3(p / 31.0 + 5.0)) * smoothstep(0.72, 0.95, d);
  base = mix(base, SOOT, crack * 0.6);
  shine += vec3(1.0, 0.40, 0.07) * crack * (0.55 + 0.45 * fine);
}

void main() {
  if (v_world.z <= u_above || v_world.z > v_cut) discard;
  vec3 n = normalize(v_normal);
  vec3 base = v_colour.rgb;
  // Magenta of any strength marks an owner-coloured face; the strength is its shade.
  bool owned = base.g == 0.0 && base.r == base.b && base.r > 0.0;
  if (owned) base = v_team.rgb * base.r;
  vec3 shine = base * v_colour.a;
  float ink = 0.0;
  float alpha = 1.0;        // below 1 only for decals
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
  } else if (v_surface >= 9) {
    terrain(base, shine, alpha);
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
  if (v_damage.x > 0.001 && v_surface < 9) wear(base, shine, owned, v_dist);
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
  // Fill: dim from above, gloomier low down, with bounce light on the walls that face the viewer.
  float high = smoothstep(0.0, 1.0, v_world.z);
  vec3 fill = mix(vec3(0.27, 0.32, 0.40), vec3(0.40, 0.43, 0.49), high) * (0.8 + 0.2 * n.z) + vec3(0.34, 0.34, 0.35) * max(n.y, 0.0);
  // Cast shadows keep some of the sun, bluish: about half as bright as the lit ground, never black.
  vec3 light = fill + vec3(0.92, 0.88, 0.80) * direct * mix(vec3(0.20, 0.28, 0.44), vec3(1.0), sun);
  // Night dims towards deep blue; owners' colours dim less, so friend and foe stay apart.
  vec3 night = mix(vec3(0.50, 0.63, 0.98), vec3(1.0), u_day);
  if (owned) night = mix(night, vec3(1.0), 0.5 * (1.0 - u_day));
  vec3 c = mix(base, INK, ink) * light * night + shine * (1.0 - 0.5 * ink);
  // The bright edge where it is still being built.
  if (v_cut < 1e3) c = mix(c, vec3(0.62, 0.92, 1.0), clamp(1.0 - (v_cut - v_world.z) / max(fwidth(v_world.z) * 2.2, 0.025), 0.0, 1.0));
  o_colour = vec4(c * v_team.a * alpha, alpha);
}`;

export const SHADOW_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_pos;
${PLACE}
uniform mat4 u_shadow;
void main() {
  place();
  vec3 at = world(a_pos);
  at.z = min(at.z, cut());
  gl_Position = u_shadow * vec4(at, 1.0);
}`;

export const SHADOW_FRAGMENT = `#version 300 es
precision mediump float;
void main() {}`;

/** The disc of a fast rotor (`ModelOptions.blur`), and with `u_ground` its faint shadow laid flat on the ground. */
export const BLUR_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_pos;
layout(location = 1) in vec4 a_normal;
layout(location = 3) in vec4 a_colour;
${PLACE}
${PROJECT}
uniform float u_ground;  // 1 to draw the shadow
uniform vec3 u_sun;
out vec2 v_model;
out vec2 v_out;          // world direction from the middle
out vec3 v_colour;
flat out vec2 v_dim;     // brightness, is an up-facing face
void main() {
  place();
  vec3 at = world(a_pos);
  if (u_ground > 0.5) at = vec3(at.xy - u_sun.xy / u_sun.z * at.z, 0.008);
  gl_Position = project(at);
  v_model = a_pos.xy;
  v_out = turned(a_pos).xy;
  bool owned = a_colour.g == 0.0 && a_colour.r == a_colour.b && a_colour.r > 0.0;
  v_colour = owned ? i_team.rgb * a_colour.r : a_colour.rgb;
  v_dim = vec2(i_team.a, a_normal.z);
}`;

export const BLUR_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_model;
in vec2 v_out;
in vec3 v_colour;
flat in vec2 v_dim;
uniform float u_ground;
uniform float u_radius;  // model units
uniform float u_day;
uniform vec3 u_sun;
out vec4 o_colour;
void main() {
  // Only the top of the disc: its sides would lie over it.
  if (v_dim.y < 0.5) discard;
  float r = length(v_model) / u_radius;
  float per = max(fwidth(r), 1e-4);                        // radius to a pixel
  float edge = clamp((1.0 - r) / per + 0.5, 0.0, 1.0);
  if (u_ground > 0.5) {
    o_colour = vec4(0.0, 0.0, 0.0, 0.13 * edge * (0.35 + 0.65 * u_day));
    return;
  }
  float a = 0.07 + 0.13 * r * r;
  float rim = clamp(1.0 - abs(r - 1.0 + per * 1.2) / (per * 1.3), 0.0, 1.0);
  // Three soft streaks, trailing back a little towards the rim.
  float turn = atan(v_model.y, v_model.x) * 3.0 + r * 2.4;
  float streak = pow(0.5 + 0.5 * cos(turn), 5.0) * smoothstep(0.12, 0.45, r) * (1.0 - 0.3 * smoothstep(0.85, 1.0, r));
  a += 0.15 * streak + 0.24 * rim;
  float lit = dot(v_out / max(length(v_out), 1e-3), normalize(u_sun.xy));
  float glint = pow(max(lit, 0.0), 6.0) * smoothstep(0.25, 0.8, r);
  a = (a + 0.10 * glint) * edge * step(r, 1.0 + per);
  vec3 c = mix(vec3(0.74, 0.80, 0.88), v_colour, 0.2) + vec3(0.20, 0.17, 0.10) * glint;
  c *= mix(vec3(0.45, 0.55, 0.85), vec3(1.0), u_day) * v_dim.x;
  o_colour = vec4(c * a, a);
}`;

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
  place();
  vec3 at = world(a_at);
  float r = a_radius * i_turn.z / ${UNITS_PER_TILE.toFixed(1)};
  gl_Position = project(at);
  gl_Position.xy += vec2(a_corner.x, -a_corner.y) * r * u_camera.z * 2.0 / u_screen;
  // Drawn a little nearer than it is, so the face it sits on does not cut it in half.
  gl_Position.z = -(at.z + r * 0.5) / ${DEPTH_RANGE.toFixed(1)};
  v_corner = a_corner;
  // A wreck's lamps die.
  v_look = vec4(a_look.rgb, a_look.a * i_wear.x * (1.0 - 0.85 * smoothstep(0.55, 0.95, i_wear.y)));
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
