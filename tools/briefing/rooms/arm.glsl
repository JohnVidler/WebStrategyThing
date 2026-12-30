// The arm a screen hangs from: a mounting plate at the foot, two pivots, a strut that runs up out of sight, and its cable.
vec2 room(vec3 p) {
  vec2 r = vec2(1e3, 0);
  U(r, box(p - vec3(0, -.98, 0), vec3(.13, .1, .05), .02), 2.);
  U(r, cyl((p - vec3(0, -.82, -.02)).xzy, .062, .06), 4.);
  U(r, max(cap(p, vec3(0, -.82, 0), vec3(.07, -.35, 0), .034), -1.), 10.);
  U(r, cap(p, vec3(-.045, -.76, -.03), vec3(.02, -.42, -.03), .012), 4.);
  U(r, cyl((p - vec3(.07, -.35, -.02)).xzy, .055, .07), 13.); U(r, cyl((p - vec3(.07, -.35, -.09)).xzy, .024, .02), 4.);
  U(r, box(p - vec3(.07, .5, .02), vec3(.034, .86, .03), .01), 1.);
  U(r, box(vec3(p.x - .07, rep(p.y, .42), p.z), vec3(.046, .02, .045), .008), 2.);
  float s = p.y; float x = .135 + .018 * sin(s * 7.); if (s > -.62) U(r, (length(vec2(p.x - x, p.z)) - .013) * .8, 6.);
  U(r, cap(p, vec3(.135 + .018 * sin(-4.34), -.62, 0), vec3(.06, -.95, 0), .013), 6.);
  return r;
}
void mapped(inout vec3 p, inout vec3 n) {}
vec3 env(vec3 rd) { return mix(vec3(.12, .16, .22), vec3(.9, .95, 1.05), smoothstep(-.4, 1., rd.y)) * .8; }
void surface(float id, vec3 p, vec3 n, float edge, inout Mat m) {}
