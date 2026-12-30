// The habitat ring: the tunnel between the crew modules (`RING` in `mothership/plan.ts`), 4.4 m wide on a floor 38 m from
// the axis, so it climbs away ahead. Everything is built along the curve: x across (windows on the right, aft), y up from the
// floor, z round the ring.
const float R = 38.;
vec3 curl(vec3 w) { return vec3(w.x, R - length(w.yz - vec2(R, 0)), atan(w.z, R - w.y) * R); }
void mapped(inout vec3 p, inout vec3 n) { float a = atan(p.z, R - p.y); p = curl(p); n.yz = vec2(n.y * cos(a) - n.z * sin(a), n.y * sin(a) + n.z * cos(a)); }
vec2 room(vec3 w) {
  vec2 r = vec2(1e3, 0);
  vec3 p = curl(w);
  float bay = rep(p.z - 1.2, 2.4), cz = rep(p.z, 2.4);
  U(r, max(p.y, p.x - 2.6), 3.);
  U(r, max(3.2 - p.y, p.x - 2.6), 9.);
  U(r, p.x + 2.2, 9.);
  // The window side, aft: a sill to sit on, a header, and one thick pane to a bay.
  { float hole = cham(vec3(bay, p.y - 1.66, p.x - 2.3), vec3(1.0, .86, .5), .28);
    U(r, max(max(2.2 - p.x, p.x - 2.6), -hole), 9.);
    float ring = max(cham(vec3(bay, p.y - 1.66, p.x - 2.22), vec3(1.07, .93, .06), .3), -cham(vec3(bay, p.y - 1.66, p.x - 2.22), vec3(.95, .81, .5), .26));
    U(r, ring, 2.);
    U(r, box(vec3(p.x - 2.0, p.y - .28, bay), vec3(.28, .28, 1.02), .03), 1.);
    U(r, box(vec3(p.x - 1.98, p.y - .61, bay), vec3(.28, .055, 1.0), .05), 8.); }
  // Ribs: a hoop every 2.4 m, square to the floor where it stands.
  { vec3 q = vec3(p.x, p.y - 1.55, cz); U(r, max(cham(q, vec3(2.25, 1.7, .12), .5), -cham(q, vec3(2.0, 1.48, .5), .45)), 1.);
    U(r, max(cham(q, vec3(2.03, 1.51, .045), .46), -cham(q, vec3(1.95, 1.43, .5), .43)), 4.);
    U(r, box(vec3(p.x + .35, p.y - 3.05, cz), vec3(1.05, .045, .1), .02), 2.); }
  // The other side: three lockers to a bay under a cupboard, all following the floor round, and a handrail.
  { float li = repc(bay, .66, 1.);
    vec3 q = vec3(p.x + 1.98, p.y - 1.02, li); U(r, box(q, vec3(.26, .92, .315), .025), 9.);
    U(r, box(q - vec3(.265, .1, .2), vec3(.012, .12, .015), .006), 4.); U(r, box(q - vec3(.26, .66, 0), vec3(.01, .045, .16), .004), 2.);
    U(r, box(vec3(p.x + 1.98, p.y - 2.2, bay), vec3(.3, .19, 1.0), .03), 1.); U(r, box(vec3(p.x + 1.98, p.y - .05, bay), vec3(.22, .05, 1.0), .01), 2.);
    U(r, length(vec2(p.x + 1.62, p.y - 1.98)) - .022, 13.); }
  // Pipes and a cable tray overhead.
  U(r, length(p.xy - vec2(1.1, 3.04)) - .065, 4.); U(r, length(p.xy - vec2(1.28, 3.06)) - .045, 13.); U(r, length(p.xy - vec2(1.43, 3.04)) - .055, 6.);
  // A mess table and its benches, a little way round.
  { vec3 q = p - vec3(-.25, 0, 8.4); U(r, box(q - vec3(0, .76, 0), vec3(.4, .03, 1.1), .02), 4.); U(r, box(vec3(q.x, q.y - .38, abs(q.z) - .8), vec3(.07, .38, .07), .02), 2.);
    U(r, box(vec3(abs(q.x) - .72, q.y - .44, q.z), vec3(.16, .05, 1.0), .04), 8.); U(r, box(vec3(abs(q.x) - .72, q.y - .2, abs(q.z) - .8), vec3(.05, .2, .05), .01), 2.);
    U(r, cyl(q - vec3(.2, .85, -.5), .035, .055), 13.); U(r, cyl(q - vec3(-.18, .85, .2), .035, .055), 9.); }
  // Guide lines on the deck.
  U(r, box(vec3(abs(p.x + .12) - 1.05, p.y, 0), vec3(.04, .012, 1.), .005), 13.);
  return r;
}
vec3 env(vec3 rd) { return vec3(0); }
void surface(float id, vec3 p, vec3 n, float edge, inout Mat m) { if (id == 9.) m.col *= vec3(.86, .85, .82); }
