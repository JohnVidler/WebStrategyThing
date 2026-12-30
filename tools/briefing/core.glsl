// A small path tracer over a signed distance field. A room file supplies room(p), surface(...) and env(rd).
uniform vec2 uRes;
uniform int uFrame;
uniform bool uCut; // a sprite: what the first ray misses is left clear
uniform vec3 uRight, uUp, uFwd;
uniform float uFocal, uFog;
uniform int uNE;
uniform vec3 eP[24], eU[24], eV[24], eE[24], eElbow[24], eAnchor[24];
uniform vec4 eInfo[24]; // half width, half height, kind (0 strip, 1 screen on an arm, 2 screen, 3 unseen light), chance up to and including this one
layout(location = 0) out vec4 o;
layout(location = 1) out vec4 oN; // the first surface's normal and distance, for the denoiser
layout(location = 2) out vec4 oA; // and its own colour

const float PI = 3.14159265;

uvec4 rs;
uint rnd1() { rs = rs * 1664525u + 1013904223u; rs.x += rs.y * rs.w; rs.y += rs.z * rs.x; rs.z += rs.x * rs.y; rs.w += rs.y * rs.z; rs ^= rs >> 16u; rs.x += rs.y * rs.w; return rs.x; }
float rnd() { return float(rnd1() >> 8u) / 16777216.0; }

vec3 env(vec3 rd);
uniform bool uDark; // a layer of light from outside only: nothing in the room shines
vec3 env(vec3 rd);
uniform float uStep;

vec2 scene(vec3 p) {
  vec2 r = room(p);
  for (int i = 0; i < uNE; i++) {
    vec4 inf = eInfo[i];
    if (inf.z > 2.5) continue; // a light with no lamp to see
    vec3 q = p - eP[i];
    float rad = length(inf.xy) + .25;
    float bound = length(q) - rad;
    if (inf.z > .5 && inf.z < 1.5) {
      // The arm, its joints and a cable that hangs a little loose.
      vec3 el = eElbow[i], an = eAnchor[i], bk = eP[i] - cross(eU[i], eV[i]) * .12;
      if (length(p - (bk + an) * .5) - length(bk - an) * .5 - length(el - (bk + an) * .5) < r.x) {
        U(r, cap(p, bk, el, .028), 4.);
        U(r, cap(p, el, an, .04), 2.);
        U(r, length(p - el) - .065, 4.);
        U(r, cap(p, bk + vec3(.05, .02, .0), (el + bk) * .5 - vec3(0, .12, 0), .012), 6.);
        U(r, cap(p, (el + bk) * .5 - vec3(0, .12, 0), el + vec3(.06, 0, 0), .012), 6.);
        U(r, cap(p, el + vec3(.06, 0, 0), an + vec3(.05, 0, 0), .014), 6.);
      }
    }
    if (bound < r.x) {
      if (bound > .3) { if (bound < r.x) r = vec2(bound, 0.); continue; }
      vec3 n = cross(eU[i], eV[i]);
      vec3 l = vec3(dot(q, eU[i]), dot(q, eV[i]), dot(q, n));
      if (inf.z < .5) U(r, box(l + vec3(0, 0, .01), vec3(inf.xy, .01), .004), 100. + float(i));
      else {
        float body = cham(l + vec3(0, 0, .055), vec3(inf.xy + .055, .06), .05);
        body = max(body, -box(l - vec3(0, 0, .03), vec3(inf.xy, .035), .01));
        U(r, body, 10.);
        U(r, box(l + vec3(0, 0, .15), vec3(inf.xy * .6, .06), .02), 2.);
        U(r, box(l + vec3(0, inf.y + .03, -.012), vec3(.05, .008, .006), .003), 11.);
        U(r, box(l + vec3(0, 0, .012), vec3(inf.xy, .006), .001), 100. + float(i));
      }
    }
  }
  return r;
}

float march(vec3 ro, vec3 rd, float far, int steps, out float id) {
  float t = 0.; id = -1.;
  for (int i = 0; i < steps; i++) {
    vec2 h = scene(ro + rd * t);
    if (h.x < .0004 + .0004 * t) { id = h.y; return t; }
    t += h.x * uStep;
    if (t > far) return far;
  }
  return t;
}
vec3 normal(vec3 p, float e) {
  vec2 k = vec2(1, -1);
  return normalize(k.xyy * scene(p + k.xyy * e).x + k.yyx * scene(p + k.yyx * e).x + k.yxy * scene(p + k.yxy * e).x + k.xxx * scene(p + k.xxx * e).x);
}
vec3 cosDir(vec3 n) {
  float a = 2. * PI * rnd(), z = 1. - 2. * rnd();
  float s = sqrt(max(0., 1. - z * z));
  return normalize(n * 1.0001 + vec3(s * cos(a), s * sin(a), z));
}

Mat material(float id, vec3 p, vec3 n) {
  if (id >= 100.) {
    Mat m = Mat(vec3(.02), .08, .04, vec3(0));
    int i = int(id - 99.5);
    if (dot(n, cross(eU[i], eV[i])) > .5) { m.emit = eE[i]; surface(id, p, n, 0., m); }
    return m;
  }
  Mat m = paint(id, p, n);
  if (uDark) m.emit = vec3(0);
  return m;
}
vec3 direct(vec3 p, vec3 n, bool volume) {
  float c = rnd(); int k = uNE - 1; float before = 0.;
  for (int i = 0; i < uNE; i++) { if (c < eInfo[i].w) { k = i; break; } }
  if (k > 0) before = eInfo[k - 1].w;
  float pdf = eInfo[k].w - before;
  vec3 q = eP[k] + eU[k] * (rnd() * 2. - 1.) * eInfo[k].x + eV[k] * (rnd() * 2. - 1.) * eInfo[k].y;
  vec3 d = q - p; float r2 = dot(d, d), r = sqrt(r2); d /= r;
  float cl = -dot(d, cross(eU[k], eV[k])), cs = volume ? 1. : dot(d, n);
  if (cl <= 0. || cs <= 0.) return vec3(0);
  float id, t = march(p, d, r - .03, 60, id);
  if (t < r - .05) return vec3(0);
  return eE[k] * cl * cs * 4. * eInfo[k].x * eInfo[k].y / (max(r2, .02) * pdf) * (volume ? 1. / (4. * PI) : 1. / PI);
}

void main() {
  uvec2 px = uvec2(gl_FragCoord.xy);
  rs = uvec4(px.x, px.y, uint(uFrame), px.x * 7919u + px.y * 104729u); rnd1(); rnd1();
  vec2 f = (gl_FragCoord.xy + vec2(rnd(), rnd()) - .5 - .5 * uRes) / uRes.y * 2.;
  vec3 rd = normalize(uRight * f.x + uUp * f.y + uFwd * uFocal), ro = uCam;
  vec3 thr = vec3(1), sum = vec3(0);
  float solid = 1.; oN = vec4(0, 0, 0, 70); oA = vec4(1);
  bool seen = true; // whether an emitter hit now counts (it was not sampled directly)
  for (int b = 0; b < 5; b++) {
    float id, t = march(ro, rd, 70., b == 0 ? 190 : 90, id);
    if (b == 0 && uFog > 0.) {
      float s = rnd() * min(t, 16.);
      sum += direct(ro + rd * s, vec3(0), true) * uFog * min(t, 16.);
    }
    if (id < 0.) { if (b == 0) { solid = 0.; oA = vec4(env(rd) + .02, 1); } if (t >= 70. && (b > 0 || !uCut)) sum += thr * env(rd); break; }
    vec3 p = ro + rd * t, n = normal(p, .0006 + .0003 * t);
    Mat m = material(id, p, n);
    if (b == 0) { oN = vec4(n, t); oA = vec4(m.col + m.emit, 1); }
    if (id >= 100.) { if (seen) sum += thr * min(m.emit, vec3(b == 0 ? 40. : 5.)); if (dot(m.emit, vec3(1)) > 0.) break; }
    else sum += thr * min(m.emit, vec3(b == 0 ? 20. : 3.));
    p += n * (.002 + .0012 * t);
    float fr = m.spec + (1. - m.spec) * pow(1. - max(0., -dot(rd, n)), 5.) * (1. - m.rough) ;
    if (rnd() < clamp(fr, 0., 1.)) {
      vec3 r = reflect(rd, n);
      rd = normalize(mix(r, cosDir(n), m.rough * m.rough));
      if (dot(rd, n) <= 0.) rd = r;
      seen = true;
      if (m.spec > .15) thr *= mix(vec3(1), m.col * 2., .5);
    } else {
      thr *= m.col;
      vec3 l = thr * direct(p, n, false);
      sum += b == 0 ? min(l, vec3(30)) : min(l, vec3(4));
      rd = cosDir(n);
      seen = false;
    }
    ro = p;
    float keep = clamp(max(thr.r, max(thr.g, thr.b)) * 2., .1, 1.);
    if (b > 1) { if (rnd() > keep) break; thr /= keep; }
  }
  if (any(isnan(sum)) || any(isinf(sum))) sum = vec3(0);
  o = vec4(min(sum, vec3(40)), uCut ? solid : 1.);
}
