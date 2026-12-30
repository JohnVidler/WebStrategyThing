// Draws one room into the page's canvas, a sample per pixel at a time, then develops it (bloom, tone curve, vignette).
import { rooms, cameraOf, unit, cross } from './rooms.js';
const q = new URLSearchParams(location.search);
const W = Number(q.get('w') ?? 1920), H = Number(q.get('h') ?? 1080), SPP = Number(q.get('spp') ?? 64);
const room = rooms[q.get('room')];
const layer = q.get('layer'); // one of the room's extra pictures of light
const get = (f) => fetch(f, { cache: 'no-store' }).then((r) => r.text());
const cut = !!room.cut, keep = q.has('keep'); // keep: light as it is, for the client to add to and develop (`roomScene.ts`)
const canvas = document.querySelector('canvas');
canvas.width = W; canvas.height = H;
const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, premultipliedAlpha: false, alpha: true });
for (const e of ['EXT_color_buffer_float', 'EXT_float_blend', 'OES_texture_float_linear']) if (!gl.getExtension(e)) throw new Error(`no ${e}`);
const VS = '#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}';
function program(fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}
const target = (w, h, mips) => {
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, mips ? 8 : 1, gl.RGBA32F, w, h);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  return { tex, fb };
};
const layers = (n) => {
  const fb = gl.createFramebuffer(), tex = Array.from({ length: n }, () => target(W, H, false).tex);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  tex.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
  gl.drawBuffers(tex.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
  return { fb, tex };
};
const bind = (p, name, unitNo, tex) => { gl.uniform1i(gl.getUniformLocation(p, name), unitNo); gl.activeTexture(gl.TEXTURE0 + unitNo); gl.bindTexture(gl.TEXTURE_2D, tex); };
// Light only (the surface's own colour divided out), smoothed across pixels that share a surface, in five widening passes.
const SMOOTH = `#version 300 es
precision highp float;uniform sampler2D t,nz,al;uniform float n;uniform int gap;out vec4 o;
float lum(vec3 c){return dot(c,vec3(.3,.6,.1));}
vec4 at(ivec2 p){vec4 c=texelFetch(t,p,0);if(gap==0)c=vec4(c.rgb/n/max(texelFetch(al,p,0).rgb/n,vec3(.03)),c.a/n);return c;}
void main(){ivec2 p=ivec2(gl_FragCoord.xy),e=textureSize(t,0)-1;vec4 c=at(p);if(gap==0){o=c;return;}
 vec4 a=texelFetch(nz,p,0)/n;vec3 s=vec3(0);float w=0.;float l=lum(c.rgb);
 // How bright it is round here: what a difference is measured against.
 float m=0.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++)m+=lum(at(clamp(p+ivec2(x,y)*gap,ivec2(0),e)).rgb)/9.;
 for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){ivec2 q=clamp(p+ivec2(x,y)*gap,ivec2(0),e);vec4 d=at(q),b=texelFetch(nz,q,0)/n;
  float k=exp(-float(x*x+y*y)*.35)*pow(max(0.,dot(a.xyz,b.xyz)),40.)*exp(-abs(a.w-b.w)/(.02*a.w*float(gap)*.5+.02))*exp(-abs(lum(d.rgb)-m)/(m*1.3+.02));
  if(length(a.xyz)<.3)k=x==0&&y==0?1.:0.;s+=d.rgb*k;w+=k;}
 o=vec4(w>1e-4?s/w:c.rgb,c.a);}`;
async function run() {
  const trace = program('#version 300 es\nprecision highp float;\nprecision highp int;\n' + (await get('/packages/client/src/briefing/rooms/common.glsl')) + (await get('core.glsl')) + (await get(['command', 'ring', 'bay'].includes(room.file) ? `/packages/client/src/briefing/rooms/${room.file}.glsl` : `rooms/${room.file}.glsl`)));
  const acc = layers(3), dev = target(W, H, true);
  gl.useProgram(trace);
  const u = (n) => gl.getUniformLocation(trace, n);
  const cam = cameraOf(room);
  gl.uniform2f(u('uRes'), W, H);
  gl.uniform3fv(u('uCam'), cam.eye); gl.uniform3fv(u('uRight'), cam.right); gl.uniform3fv(u('uUp'), cam.up); gl.uniform3fv(u('uFwd'), cam.fwd);
  gl.uniform1i(u('uCut'), cut || keep ? 1 : 0); gl.uniform1f(u('uFocal'), cam.focal); gl.uniform1f(u('uFog'), room.fog ?? 0); gl.uniform1f(u('uStep'), room.step ?? 0.95);
  gl.uniform1i(u('uDark'), layer ? 1 : 0);
  const all = [...(layer ? room.layers[layer] : room.lights).map((l) => ({ kind: 0, ...l })), ...room.screens.map((s) => ({ ...s, kind: s.arm ? 1 : 2 }))];
  const power = all.map((l) => Math.max(0.02, (l.e[0] + l.e[1] + l.e[2]) * l.w * l.h) ** 0.6);
  const total = power.reduce((a, b) => a + b);
  let run = 0;
  gl.uniform1i(u('uNE'), all.length);
  all.forEach((l, i) => {
    run += power[i] / total;
    gl.uniform3fv(u(`eP[${i}]`), l.at); gl.uniform3fv(u(`eU[${i}]`), unit(l.u)); gl.uniform3fv(u(`eV[${i}]`), unit(l.v)); gl.uniform3fv(u(`eE[${i}]`), l.e);
    gl.uniform3fv(u(`eElbow[${i}]`), l.arm?.[0] ?? [0, 0, 0]); gl.uniform3fv(u(`eAnchor[${i}]`), l.arm?.[1] ?? [0, 0, 0]);
    gl.uniform4f(u(`eInfo[${i}]`), l.w / 2, l.h / 2, l.kind, i === all.length - 1 ? 1.01 : run);
  });
  gl.bindFramebuffer(gl.FRAMEBUFFER, acc.fb); gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.enable(gl.SCISSOR_TEST);
  const T = 270, one = new Float32Array(4);
  for (let s = 0; s < SPP; s++) {
    gl.uniform1i(u('uFrame'), s + 1);
    for (let y = 0; y < H; y += T) { gl.scissor(0, y, W, T); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.flush(); }
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, one); // waits, so the queue never grows
    window.__at = s + 1;
    if (s % 4 === 3) await new Promise((r) => setTimeout(r));
  }
  gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST);
  const smooth = program(SMOOTH), ping = [target(W, H, false), target(W, H, false)];
  gl.useProgram(smooth); gl.uniform1f(gl.getUniformLocation(smooth, 'n'), SPP);
  let from = acc.tex[0];
  [0, 1, 2, 4, 8].slice(0, q.has('raw') ? 1 : 5).forEach((gap, i) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, ping[i % 2].fb); gl.uniform1i(gl.getUniformLocation(smooth, 'gap'), gap);
    bind(smooth, 't', 0, from); bind(smooth, 'nz', 1, acc.tex[1]); bind(smooth, 'al', 2, acc.tex[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 3); from = ping[i % 2].tex;
  });
  const copy = program('#version 300 es\nprecision highp float;uniform sampler2D t,al;uniform float n;out vec4 o;void main(){ivec2 p=ivec2(gl_FragCoord.xy);vec4 c=texelFetch(t,p,0);o=vec4(c.rgb*max(texelFetch(al,p,0).rgb/n,vec3(.03)),c.a);}');
  gl.useProgram(copy); gl.uniform1f(gl.getUniformLocation(copy, 'n'), SPP); bind(copy, 't', 0, from); bind(copy, 'al', 1, acc.tex[2]);
  gl.bindFramebuffer(gl.FRAMEBUFFER, dev.fb); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, dev.tex); gl.generateMipmap(gl.TEXTURE_2D);
  const post = program(`#version 300 es
precision highp float;uniform sampler2D t;uniform vec2 r;uniform float ex;uniform bool cut,keep;out vec4 o;
vec3 soft(vec2 u,float l){vec2 d=exp2(l)/r;vec3 s=vec3(0);for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){float w=exp(-float(x*x+y*y)*.4);s+=min(textureLod(t,u+vec2(x,y)*d*.8,l).rgb,vec3(6))*w;}return s/7.4;}
vec3 aces(vec3 x){return clamp(x*(2.51*x+.03)/(x*(2.43*x+.59)+.14),0.,1.);}
void main(){vec2 u=gl_FragCoord.xy/r;ivec2 p=ivec2(gl_FragCoord.xy);
 vec4 first=texelFetch(t,p,0);vec3 c=first.rgb;
 if(cut){o=vec4(pow(aces(c/max(first.a,.001)*ex),vec3(1./2.2)),first.a);return;}
 if(keep){vec3 b=first.rgb*.86+soft(u,2.)*.06+soft(u,4.)*.05+soft(u,6.)*.04;o=vec4(pow(clamp(b/max(first.a,.02)/4.,0.,1.),vec3(1./2.2)),first.a);return;}
 // Lone bright grains: held to the brightest neighbour.
 vec3 hi=vec3(0);for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++)if(x!=0||y!=0)hi=max(hi,texelFetch(t,clamp(p+ivec2(x,y),ivec2(0),ivec2(r)-1),0).rgb);
 c=min(c,hi*1.05+.002);
 c=c*.86+soft(u,2.)*.06+soft(u,4.)*.05+soft(u,6.)*.04;
 vec2 v=(u-.5)*vec2(1.5,1.3);c*=1.-.55*smoothstep(.25,1.1,length(v));
 c=pow(aces(c*ex),vec3(1./2.2));o=vec4(c,1);}`);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(post);
  gl.uniform2f(gl.getUniformLocation(post, 'r'), W, H); gl.uniform1i(gl.getUniformLocation(post, 'cut'), cut ? 1 : 0); gl.uniform1i(gl.getUniformLocation(post, 'keep'), keep ? 1 : 0); gl.uniform1f(gl.getUniformLocation(post, 'ex'), room.exposure ?? 1);
  gl.drawArrays(gl.TRIANGLES, 0, 3); gl.finish();
  window.__ready = true;
}
run().catch((e) => (window.__error = String(e)));
