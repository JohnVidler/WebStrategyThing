// A screen's housing seen square on, hollow in the middle: stretched round any screen or panel.
vec2 room(vec3 p) {
  vec2 r = vec2(1e3, 0);
  float body = cham(p, vec3(.5, .5, .07), .13), hole = cham(p, vec3(.395, .395, .5), .06);
  U(r, max(body, -hole), 10.);
  float lip = max(cham(p + vec3(0, 0, .07), vec3(.425, .425, .022), .075), -cham(p, vec3(.398, .398, .5), .062)); U(r, lip, 2.);
  vec3 c = vec3(abs(p.xy) - .425, p.z + .075); U(r, cyl(vec3(c.x + .0, c.z, c.y).xyz - vec3(0, 0, 0), .017, .012), 4.);
  return r;
}
void mapped(inout vec3 p, inout vec3 n) {}
vec3 env(vec3 rd) { return mix(vec3(.12, .16, .22), vec3(.9, .95, 1.05), smoothstep(-.4, 1., rd.y)) * .8; }
void surface(float id, vec3 p, vec3 n, float edge, inout Mat m) { if (id == 10.) m.col = mix(vec3(.10, .115, .135), vec3(.3, .33, .37), edge * .7); }
