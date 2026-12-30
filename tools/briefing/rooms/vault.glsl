// The signal vault: a narrow eight-sided shaft of receivers round the ship's listening core, thick with cable.
vec2 room(vec3 p) {
  vec2 r = vec2(1e3, 0); float sx = abs(p.x);
  U(r, p.y, 3.);
  float w = min(3.0 - sx, (3.55 - sx + 3.6 - p.y) * .7071 - .75); U(r, w, 2.);
  U(r, min(3.9 - p.y, min(9. - p.z, p.z + 6.)), 2.);
  // Racks: bays of receivers along both sides, a frame between each.
  { vec3 q = vec3(sx - 2.72, p.y - 1.55, rep(p.z + .1, 1.3)); U(r, box(q, vec3(.22, 1.4, .5), .02), 12.); U(r, box(q, vec3(.17, 1.5, .62), .02), 2.);
    vec3 h = vec3(q.x + .23, rep(q.y, .44), abs(q.z) - .43); if (abs(q.y) < 1.4) U(r, box(h, vec3(.03, .09, .012), .01), 4.); }
  // Hoops.
  { vec3 q = vec3(p.x, p.y - 1.7, rep(p.z + .75, 2.6)); U(r, max(cham(q, vec3(3.1, 2.2, .12), 1.), -cham(q, vec3(2.55, 1.95, .5), .9)), 1.); U(r, max(cham(q, vec3(2.6, 2.0, .035), .95), -cham(q, vec3(2.51, 1.91, .5), .9)), 4.); }
  // The core at the far end: a stack of finned rings with light between them, hung in struts.
  { vec3 q = p - vec3(0, 0, 5.4); float l = length(q.xz);
    U(r, cyl(q - vec3(0, 1.8, 0), .52, 2.), 21.);
    float y = rep(q.y - .1, .36); U(r, max(cyl(vec3(q.x, y, q.z), .86 - .1 * abs(floor((q.y - .1) / .36 + .5) - 5.) * .5, .1), q.y - 3.7), 1.);
    float a = atan(q.x, q.z); float s = 6.2831853 / 6.; vec2 c = rot(q.xz, -s * floor(a / s + .5)); U(r, box(vec3(c.x, q.y - 1.9, c.y - 1.0), vec3(.05, 2., .07), .02), 13.);
    U(r, cyl(q - vec3(0, .14, 0), 1.35, .14), 1.); U(r, cyl(q - vec3(0, .27, 0), 1.36, .03), 5.); }
  // Cable: looms along the roof corners and loops between the hoops.
  for (int i = 0; i < 5; i++) { float k = float(i), z = rep(p.z + .75 + 1.3, 2.6); float sag = (.13 + .06 * k) * (1. - z * z / 1.69); vec2 c = vec2(1.0 + k * .2 + .05 * sin(p.z * 1.3 + k), 3.42 - k * .1 - sag); U(r, (length(vec2(sx, p.y) - c) - (.035 + .012 * mod(k, 3.))) * .85, 6.); }
  for (int i = 0; i < 3; i++) { float k = float(i); vec2 c = vec2(1.55 + k * .12 + .09 * sin(p.z * .9 + k * 2.), .035); U(r, (length(vec2(sx, p.y) - c) - .035) * .8, 6.); }
  // A bench of patch panels in front of the core.
  { vec3 q = p - vec3(0, 0, 2.7); U(r, box(q - vec3(0, .42, 0), vec3(1.05, .42, .3), .03), 1.); vec3 t = q - vec3(0, .93, 0); t.yz = rot(t.yz, -.45); U(r, box(t, vec3(1.08, .05, .36), .02), 7.); }
  return r;
}
void mapped(inout vec3 p, inout vec3 n) {}
vec3 env(vec3 rd) { return vec3(0); }
void surface(float id, vec3 p, vec3 n, float edge, inout Mat m) {
  if (id == 21.) { m.col = vec3(.1); m.emit = vec3(.35, 1.5, 1.45) * (1.2 + 1.8 * step(.4, h1(floor(vec2(atan(p.x, p.z - 5.4) * 14., p.y * 26.))))); }
}
