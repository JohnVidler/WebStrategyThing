// The command deck: a lit chart table, desks in two tiers behind it, screens on arms from a ceiling rail.
vec2 room(vec3 p) {
  vec2 r = vec2(1e3, 0);
  vec3 q = p; float sx = abs(p.x);
  U(r, p.y, 3.);
  // Side walls lean in above head height; frames every 1.6 m carry the roof.
  float wall = min(4.7 - sx, (4.7 - sx + (3.0 - p.y) * .9) * .743 + .35);
  U(r, wall, 1.);
  U(r, 3.45 - p.y, 2.);
  U(r, 8. - p.z, 1.);
  U(r, p.z + 6., 2.);
  vec3 f = vec3(sx - 4.55, p.y - 1.7, rep(p.z - .4, 1.6));
  U(r, box(f, vec3(.22, 1.9, .11), .03), 2.);
  U(r, box(vec3(p.x, p.y - 3.42, rep(p.z - .4, 1.6)), vec3(4.6, .13, .1), .03), 2.);
  U(r, box(vec3(sx - 4.32, p.y - 1.25, rep(p.z - .4, 1.6)), vec3(.03, .5, .05), .01), 13.);
  // Ducts and cable trays along the roof.
  U(r, cyl(vec3(sx - 2.3, p.z - 1., p.y - 3.3).xyz, .1, 7.), 4.);
  U(r, box(vec3(sx - 4.05, p.y - 3.05, p.z - 1.), vec3(.22, .09, 7.), .02), 2.);
  U(r, cap(vec3(sx, p.y, p.z), vec3(4.0, 3.17, -6.), vec3(4.0, 3.17, 8.), .05), 6.);
  // The rail the screens' arms run on: a curved bar, two hangers.
  { vec2 c = vec2(p.x, p.z + 3.6); float d = length(vec2(length(c) - 3.5, p.y - 3.34) / vec2(1.)); U(r, max(d - .07, -p.z - 2.2), 4.); }
  for (int i = 0; i < 2; i++) { float s = i == 0 ? 3.2 : 0.; vec3 l = i == 0 ? vec3(sx - 3.2, p.y - 3.38, p.z - 1.6) : vec3(p.x, p.y - 3.38, p.z - 4.7); vec3 b = i == 0 ? vec3(.2, .055, 1.32) : vec3(1.8, .055, .17); U(r, box(l, b, .02), 10.); }
  // The chart table: a long hexagonal top on a heavy plinth, a padded rail and a control strip along the near edge.
  q = p - vec3(0, 0, .75);
  { float hex = max(abs(q.x) + abs(q.z) * .42 - 2.05, abs(q.z) - 1.1);
    float top = max(hex, abs(q.y - .86) - .075);
    float well = max(max(abs(q.x) - 1.46, abs(q.z) - .86), .915 - q.y);
    U(r, max(top, -well), 10.);
    U(r, max(abs(hex) - .035, abs(q.y - .93) - .028) , 6.);
    U(r, max(hex + .55, abs(q.y - .42) - .42), 1.);
    U(r, max(hex + .35, abs(q.y - .07) - .07), 2.);
    U(r, box(vec3(q.x, q.y - .83, q.z + 1.12), vec3(1.2, .045, .03), .01), 7.); }
  // Things left on the glass.
  U(r, box(vec3(rot(q.xz - vec2(.85, .35), .5), q.y - .95).xzy, vec3(.15, .008, .1), .004), 6.);
  U(r, cyl(q - vec3(-1.15, .99, .5), .038, .05), 9.);
  // Two tiers of desks across the back, with monitors and people-sized gaps.
  for (int i = 0; i < 2; i++) {
    float fi = float(i); vec3 d = p - vec3(0, fi * .38, 4.0 + fi * 1.65);
    if (i == 1) U(r, box(p - vec3(.9, .19, 6.6), vec3(3.8, .19, 1.7), .02), 3.);
    d.x -= .9 * fi; float n = 1.;
    vec3 e = vec3(rep(d.x, 2.1), d.y, d.z); if (abs(d.x) > 3.15) e.x = sx > 0. ? abs(d.x) - 2.1 : 0.;
    U(r, box(e - vec3(0, .42, 0), vec3(.92, .42, .34), .04), 1.);
    { vec3 t = e - vec3(0, .9, 0); t.yz = rot(t.yz, -.32); U(r, box(t, vec3(.96, .05, .4), .02), 7.); }
    U(r, box(e - vec3(0, 1.12, .3), vec3(.92, .2, .12), .03), 2.);
    { vec3 mo = vec3(rep(clamp(e.x, -.9, .9), .6), e.y - 1.12, e.z - .17); U(r, box(mo, vec3(.24, .17, .03), .015), 2.); U(r, box(mo + vec3(0, 0, .03), vec3(.205, .135, .006), .003), 16.); }
    U(r, box(e - vec3(0, 1.345, .3), vec3(.96, .022, .17), .01), 9.);
    U(r, box(vec3(abs(e.x) - .72, e.y - .45, e.z + .36), vec3(.05, .35, .02), .01), 13.);
    // Chairs pushed in.
    vec3 c = e - vec3(.05, 0, -.85); U(r, box(c - vec3(0, .5, 0), vec3(.24, .05, .23), .04), 8.); U(r, box(c - vec3(0, .86, -.24), vec3(.22, .3, .045), .04), 8.); U(r, cyl(c - vec3(0, .24, 0), .035, .24), 4.);
  }
  // Racks along both sides, and the lit way out at the back left.
  { vec3 k = vec3(sx - 4.15, p.y - 1.15, rep(p.z - 1.2, 1.6)); U(r, box(k, vec3(.34, 1.15, .6), .03), 12.); U(r, box(k + vec3(.35, 1.02, 0), vec3(.02, .06, .55), .01), 5.); }
  { vec3 d = p - vec3(-3.6, 1.55, 7.95); float hole = cham(d, vec3(.72, 1.15, .4), .3); U(r, max(cham(d, vec3(.95, 1.38, .16), .36), -hole), 4.); }
  return r;
}
void mapped(inout vec3 p, inout vec3 n) {}
vec3 env(vec3 rd) { return vec3(0); }
void surface(float id, vec3 p, vec3 n, float edge, inout Mat m) {
  if (id == 100.) { // the chart on the table: contours, a grid and the landing site
    vec2 u = vec2(p.x, p.z - .75); float h = fbm(vec3(u * 1.5 + 4., 2.)); float c = abs(fract(h * 16.) - .5);
    float line = smoothstep(.40, .47, c); vec2 g = abs(fract(u / .2) - .5) * .2; line = max(line * .8, .45 * (1. - smoothstep(.001, .003, .1 - max(g.x, g.y))));
    float d = length(u - vec2(-.35, -.1)); line = max(line, 1. - smoothstep(.004, .008, min(abs(d - .13), abs(d - .06))));
    vec3 paper = mix(vec3(.20, .34, .42), vec3(.32, .46, .50), h); m.emit = mix(paper, vec3(.02, .06, .09), line) * 1.5;
  }
}
