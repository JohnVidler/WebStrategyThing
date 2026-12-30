// The pod controllers' cabin on top of the spine (`CABIN` in `mothership/model.ts`): dark, with a wide window from knee
// height to the roof, over the starboard cradles. The origin is on the floor, a metre in from the window's outside face.
void mapped(inout vec3 p, inout vec3 n) {}
vec2 room(vec3 p) {
  vec2 r = vec2(1e3, 0); float sx = abs(p.x);
  U(r, max(p.y, p.z - .95), 3.);
  U(r, max(3.1 - p.y, p.z - .95), 2.);
  U(r, max(2.95 - sx, p.z - .95), 1.);
  U(r, p.z + 5., 2.);
  vec3 q = p - vec3(0, 1.62, .8);
  float hole = cham(q, vec3(2.45, 1.3, 1.), .55);
  U(r, max(box(q, vec3(4., 2.6, .2), .02), -hole), 1.);
  U(r, max(cham(q + vec3(0, 0, .2), vec3(2.6, 1.45, .07), .61), -hole), 2.);
  // Bolts round the frame, and two raked bars that carry the glass.
  { vec3 b = vec3(rep(q.x, .3), abs(q.y) - 1.375, q.z + .28); if (sx < 2.0) U(r, cyl(b.xzy, .022, .02), 4.); }
  { float s = sx - 1.42 + (p.y - 1.62) * .13; U(r, max(max(abs(s) - .04, abs(q.z) - .09), abs(q.y) - 1.36), 4.); }
  // A kerb and a rail in front of the glass.
  U(r, box(p - vec3(0, .1, .5), vec3(2.9, .1, .1), .02), 5.);
  U(r, cap(vec3(sx, p.y, p.z), vec3(0, .92, .34), vec3(1.5, .92, .34), .022), 13.); U(r, cap(vec3(sx, p.y, p.z), vec3(1.5, .92, .34), vec3(1.5, 0, .34), .018), 13.); U(r, cap(p, vec3(0, .92, .34), vec3(0, 0, .34), .018), 13.);
  // Control desks down both sides, turned in towards the middle.
  { vec3 d = vec3(sx - 2.25, p.y, p.z + .35); d.xz = rot(d.xz, -.5); vec3 t = d - vec3(0, .92, 0); t.xy = rot(t.xy, .3); U(r, box(t, vec3(.42, .05, .95), .02), 7.); U(r, box(d - vec3(.1, .42, 0), vec3(.3, .42, .9), .03), 1.);
    U(r, box(d - vec3(.42, 1.28, 0), vec3(.05, .32, .85), .02), 2.); U(r, box(vec3(d.x - .365, d.y - 1.28, abs(d.z) - .42), vec3(.006, .24, .36), .003), 16.); U(r, box(t - vec3(-.42, .03, 0), vec3(.02, .035, .95), .01), 5.); }
  // Racks behind them, boxes and looms overhead.
  U(r, box(vec3(sx - 2.72, p.y - 1.2, p.z + 2.6), vec3(.26, 1.2, .9), .03), 12.);
  U(r, box(vec3(sx - 1.6, p.y - 3.08, p.z + .7), vec3(.6, .05, .12), .02), 4.);
  U(r, box(vec3(p.x, p.y - 3.02, p.z - .2), vec3(2.7, .1, .14), .03), 2.);
  for (int i = 0; i < 3; i++) { float k = float(i); U(r, cap(vec3(sx, p.y, p.z), vec3(2.35 - k * .09, 3.05, -3.), vec3(2.35 - k * .09, 3.0 - .03 * k, .5), .03), k == 1. ? 13. : 6.); }
  return r;
}
vec3 env(vec3 rd) { return vec3(0); }
void surface(float id, vec3 p, vec3 n, float edge, inout Mat m) {}
