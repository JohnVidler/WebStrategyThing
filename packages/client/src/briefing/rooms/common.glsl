// Shared by the tracer that prints the briefing rooms (`tools/briefing/`) and the client that relights them (`roomScene.ts`):
// distance-field shapes, noise and the ship's interior materials. A room file supplies room, mapped and surface.
struct Mat { vec3 col; float rough; float spec; vec3 emit; };
float h1(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float h3(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vn(vec3 p) { vec3 i = floor(p), f = fract(p); f *= f * (3. - 2. * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm(vec3 p) { return .5 * vn(p) + .27 * vn(p * 2.1 + 3.) + .15 * vn(p * 4.3 + 7.) + .08 * vn(p * 9.1); }

float box(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.) - r; }
// A box whose edges along z are cut at 45 degrees by c.
float cham(vec3 p, vec3 b, float c) { vec3 q = abs(p) - b; float d = max(max(q.x, q.y), q.z); return max(d, (q.x + q.y + c) * .7071); }
float cyl(vec3 p, float r, float h) { vec2 d = vec2(length(p.xz) - r, abs(p.y) - h); return min(max(d.x, d.y), 0.) + length(max(d, 0.)); }
float cap(vec3 p, vec3 a, vec3 b, float r) { vec3 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0., 1.)) - r; }
vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(p.x * c + p.y * s, -p.x * s + p.y * c); }
float rep(float x, float s) { return x - s * floor(x / s + .5); }
float repc(float x, float s, float n) { return x - s * clamp(floor(x / s + .5), -n, n); }
void U(inout vec2 r, float d, float m) { if (d < r.x) r = vec2(d, m); }


vec2 room(vec3 p);                       // distance to the room's nearest surface, and its material
vec2 scene(vec3 p);                      // the same, with anything the caller adds
void mapped(inout vec3 p, inout vec3 n); // a place in the room as measured along its surfaces
void surface(float id, vec3 p, vec3 n, float edge, inout Mat m);
uniform vec3 uCam;

// Fitted plates: square bays, each left whole or split in two or three. x the seam (0..1), y a random number for the plate, z fastener dots.
vec3 plates(vec2 uv, vec2 size) {
  vec2 c = floor(uv / size), f = fract(uv / size) * size, s = size; float r = h1(c + 7.), k = r > .66 ? 3. : r > .25 ? 2. : 1.;
  if (h1(c + 31.) > .55) { s.x /= k; c = c * 5. + vec2(floor(f.x / s.x), 0.); f.x = mod(f.x, s.x); } else { s.y /= k; c = c * 5. + vec2(0., floor(f.y / s.y)); f.y = mod(f.y, s.y); }
  vec2 e = min(f, s - f), b = abs(e - .04);
  float dots = 1. - smoothstep(.006, .009, length(b));
  return vec3(1. - smoothstep(.003, .008, min(e.x, e.y)), h1(c + 17.), dots);
}
vec2 facing(vec3 p, vec3 n) { vec3 a = abs(n); return a.y > a.x && a.y > a.z ? p.xz : a.x > a.z ? p.zy : p.xy; }

// The shared materials. 1 plates, 2 dark structure, 3 deck, 4 bare metal, 5 hazard stripes, 6 rubber, 7 console face,
// 8 upholstery, 9 pale panel, 10 screen housing, 11 small amber lamp, 12 rack of lights, 13 gold paint, 14 small red lamp, 15 small blue lamp
Mat paint(float id, vec3 p, vec3 n) {
  Mat m = Mat(vec3(.2), .5, .04, vec3(0));
  float in_ = scene(p - n * .018).x;
  float edge = clamp((in_ + .018 - .0011 * length(p - uCam)) / .018, 0., 1.);
  // From here on, places are along the room's own surfaces: in the ring they follow the floor round.
  mapped(p, n);
  float g = fbm(p * 2.3), fine = fbm(p * 14.);
  vec2 uv = facing(p, n);
  if (id < 1.5) { vec3 k = plates(uv + .37, vec2(1.25, 1.05)); m.col = vec3(.17, .195, .23) * (.8 + .4 * k.y); m.col *= 1. - .8 * k.x; m.col = mix(m.col, vec3(.05), k.z * .6); m.rough = .45 + .2 * k.y; m.spec = .06; }
  else if (id < 2.5) { m.col = vec3(.045, .052, .063); m.rough = .4; m.spec = .06; }
  else if (id < 3.5) { vec2 c = abs(fract(uv * vec2(16., 16.)) - .5); float hole = smoothstep(.36, .30, max(c.x, c.y)); m.col = mix(vec3(.12, .13, .15), vec3(.015), hole * .85); m.rough = .32; m.spec = mix(.1, .02, hole);
    vec2 e = abs(fract(uv / 1.2) - .5) * 1.2; float s = smoothstep(.585, .592, max(e.x, e.y)); m.col = mix(m.col, vec3(.15, .16, .18), smoothstep(.555, .56, max(e.x, e.y))); m.col *= 1. - s * .85; }
  else if (id < 4.5) { m.col = vec3(.34, .37, .41); m.rough = .28; m.spec = .35; }
  else if (id < 5.5) { float s = step(.5, fract((uv.x + uv.y) * 5.)); m.col = mix(vec3(.02), vec3(.62, .40, .06), s); m.col = mix(m.col, vec3(.13), smoothstep(.5, .62, fine) * .8); m.rough = .5; }
  else if (id < 6.5) { m.col = vec3(.018); m.rough = .6; }
  else if (id < 7.5) { m.col = vec3(.07, .08, .095); m.rough = .4; m.spec = .05;
    // Blocks of keys, most of them dark; a lit block keeps to one colour.
    vec2 q = uv * 28., c = floor(q), f = abs(fract(q) - .5), bl = floor(q / vec2(7., 5.)); float r = h1(c), z = h1(bl + 5.), z2 = h1(bl + 71.);
    vec2 in7 = q - bl * vec2(7., 5.); float gap = step(in7.x, 6.) * step(in7.y, 4.);
    if (z > .3) { float b = step(max(f.x, f.y), .33) * gap; m.col = mix(m.col, vec3(.15, .16, .18), b); if (r > (z > .8 ? .35 : .93)) m.emit = b * (z2 > .9 ? vec3(1.3, .12, .06) : z2 > .3 ? vec3(1.2, .6, .16) : vec3(.2, .55, 1.)) * .55; } }
  else if (id < 8.5) { m.col = vec3(.10, .055, .035) * (.8 + .5 * fine); m.rough = .8; float s = abs(fract(uv.x * 5.) - .5); m.col *= .45 + .55 * smoothstep(.0, .1, .5 - s); }
  else if (id < 9.5) { vec3 k = plates(uv + .2, vec2(1.6, 1.2)); m.col = vec3(.44, .46, .47) * (.88 + .2 * k.y); m.col *= 1. - .75 * k.x; m.rough = .5; }
  else if (id < 10.5) { m.col = vec3(.085, .095, .11); m.rough = .35; m.spec = .06; }
  else if (id < 11.5) { m.col = vec3(.1); m.emit = vec3(3., 1.5, .4) * 1.2; return m; }
  else if (id < 12.5) { m.col = vec3(.035, .04, .048); m.rough = .35; m.spec = .06;
    vec2 q = uv * vec2(30., 18.), c = floor(q), f = abs(fract(q) - .5); float unit = floor(uv.y / .22), r = h1(c + 3.);
    m.col *= .7 + .9 * h1(vec2(unit, floor(uv.x / .7))); m.col *= smoothstep(.0, .012, abs(rep(uv.y, .22)));
    if (h1(vec2(unit, 2. + floor(uv.x / .35))) > .62 && r > .78) m.emit = step(max(f.x * .9, f.y * 1.4), .22) * (r > .965 ? vec3(1.6, .2, .1) : r > .88 ? vec3(1.3, .7, .2) : vec3(.12, .75, .85)); }
  else if (id < 13.5) { m.col = vec3(.5, .33, .07); m.rough = .45; }
  else if (id < 14.5) { m.col = vec3(.1); m.emit = vec3(5., .5, .2); return m; }
  else if (id < 15.5) { m.col = vec3(.1); m.emit = vec3(.6, 1.6, 3.4); return m; }
  else if (id < 16.5) { // a small working display: lines of text and a trace
    m.col = vec3(.03); m.rough = .15; vec2 q = uv * vec2(46., 30.), c = floor(q); float txt = step(h1(c), .55) * step(h1(vec2(c.y, 4.)), .7) * step(.35, fract(q.y));
    vec3 hue = h1(floor(uv / 1.05) + 3.) > .4 ? vec3(.25, .75, 1.) : vec3(1., .6, .2); m.emit = hue * (.10 + .75 * txt); return m; }
  // Wear: grime in patches, paint gone from the edges.
  m.col *= .62 + .7 * g;
  float bare = edge * smoothstep(.35, .6, fine + .15);
  if (id != 6. && id != 8.) { m.col = mix(m.col, vec3(.36, .39, .43), bare * .55); m.spec = mix(m.spec, .2, bare); }
  m.rough = clamp(m.rough + (g - .5) * .35, .12, 1.);
  surface(id, p, n, edge, m);
  return m;
}

