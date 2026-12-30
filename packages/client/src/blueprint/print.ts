/** What the blueprint sheets share: line drawings of the game's own meshes, and the paper, lines and lettering to dress them with. */
import { STRIDE, type Point } from '../mothership/builder';
import { compile } from '../mothership/outside';
import { hullVertex } from '../mothership/shaders';

export const W = 4200, H = 2960;
export const PAPER = '#0b2340';
export const LINE = 'rgba(190, 220, 255, 0.9)', FAINT = 'rgba(150, 190, 235, 0.45)', NOTE = '#ffc861';

const PROJECT = `
uniform mat4 u_craft;
uniform vec3 u_right, u_up, u_ahead, u_middle;
uniform vec2 u_half;
uniform float u_deep;
vec4 project(vec3 p) { vec3 q = p - u_middle; return vec4(dot(q, u_right) / u_half.x, dot(q, u_up) / u_half.y, dot(q, u_ahead) / u_deep, 1.0); }`;
const FACES = `#version 300 es
precision highp float;
in vec3 v_normal; in float v_dist; in vec3 v_at;
uniform vec3 u_ahead, u_middle; uniform vec2 u_slab;
layout(location = 0) out vec4 o_face; layout(location = 1) out vec4 o_line;
void main() {
  float d = dot(v_at - u_middle, u_ahead);
  if (d < u_slab.x || d > u_slab.y) discard;
  o_face = vec4(normalize(v_normal), d);
  o_line = vec4(1.0 - smoothstep(0.0, 1.0, v_dist / (fwidth(v_dist) * 1.6 + 1e-4)), 0.0, 0.0, 1.0);
}`;
/** Lines where the face or the depth changes, a pale wash that is stronger the nearer a face is to square on. */
const INK_PASS = `#version 300 es
precision highp float;
uniform sampler2D u_face, u_line; uniform vec3 u_ahead; uniform float u_step;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy); vec4 a = texelFetch(u_face, p, 0); bool on = length(a.xyz) > 0.5;
  float line = on ? texelFetch(u_line, p, 0).r * 0.55 : 0.0, outer = 0.0;
  for (int i = 0; i < 4; i++) {
    ivec2 s = ivec2(i == 0 ? 1 : i == 1 ? -1 : 0, i == 2 ? 1 : i == 3 ? -1 : 0) * 2; vec4 b = texelFetch(u_face, clamp(p + s, ivec2(0), textureSize(u_face, 0) - 1), 0); bool there = length(b.xyz) > 0.5;
    if (there != on) outer = 1.0;
    else if (on) { outer = max(outer, 0.8 * smoothstep(u_step, u_step * 3.0, abs(a.w - b.w) - u_step * 0.6 * abs(1.0 - abs(dot(a.xyz, u_ahead))))); line = max(line, 0.5 * step(dot(a.xyz, b.xyz), 0.75)); }
  }
  float wash = on ? 0.05 + 0.10 * abs(dot(a.xyz, u_ahead)) : 0.0;
  float k = clamp(max(max(line, outer), wash), 0.0, 1.0);
  o = vec4(vec3(0.76, 0.88, 1.0) * k, k);
}`;

export interface View { readonly ahead: Point; readonly right: Point; readonly up: Point; readonly middle: Point; /** Half the width and height shown, model units. */ readonly half: readonly [number, number]; readonly slab?: readonly [number, number] }

/** One mesh of what is to be printed: moved to `at`, then turned about its length (radians). */
export interface Part { readonly vertices: Uint8Array<ArrayBuffer>; readonly count: number; readonly at?: Point; readonly roll?: number }
export type Print = (view: View, scale: number) => HTMLCanvasElement;

/** Prints line drawings of `models`. `step` is the smallest change of depth that gets a full line, in model units: about a hundredth of the thing's size. */
export function printer(models: readonly Part[], step: number): (view: View, scale: number) => HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false })!;
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('no float targets');
  const faces = compile(gl, hullVertex(PROJECT), FACES), ink = compile(gl, '#version 300 es\nvoid main() { gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0); }', INK_PASS);
  const load = (vertices: Uint8Array<ArrayBuffer>): WebGLVertexArrayObject => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    ([[3, gl.FLOAT, false, 0], [4, gl.BYTE, true, 12], [4, gl.BYTE, true, 16], [4, gl.UNSIGNED_BYTE, true, 20], [1, gl.FLOAT, false, 24], [2, gl.FLOAT, false, 28]] as const).forEach(([size, type, norm, offset], i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, type, norm, STRIDE, offset);
    });
    return vao;
  };
  const parts = models.map((m) => ({ vao: load(m.vertices), count: m.count, at: m.at ?? [0, 0, 0], roll: m.roll ?? 0 })), deep = step * 400;
  const empty = gl.createVertexArray();
  return (view, scale) => {
    const w = Math.round(view.half[0] * 2 * scale * 2), h = Math.round(view.half[1] * 2 * scale * 2);
    canvas.width = w;
    canvas.height = h;
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    const tex = [gl.RGBA32F, gl.RGBA8].map((format, i) => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0);
      return t;
    });
    const depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.viewport(0, 0, w, h);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(faces);
    const u = (p: WebGLProgram, n: string): WebGLUniformLocation | null => gl.getUniformLocation(p, n);
    for (const k of ['right', 'up', 'ahead', 'middle'] as const) gl.uniform3f(u(faces, `u_${k}`), ...view[k]);
    gl.uniform2f(u(faces, 'u_half'), view.half[0], view.half[1]);
    gl.uniform2f(u(faces, 'u_slab'), ...(view.slab ?? [-deep, deep] as const));
    gl.uniform1f(u(faces, 'u_deep'), deep);
    for (const p of parts) {
      const c = Math.cos(p.roll), s = Math.sin(p.roll);
      gl.uniformMatrix4fv(u(faces, 'u_craft'), false, [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, p.at[0], p.at[1], p.at[2], 1]);
      gl.bindVertexArray(p.vao);
      gl.drawArrays(gl.TRIANGLES, 0, p.count);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(ink);
    gl.uniform1i(u(ink, 'u_face'), 0);
    gl.uniform1i(u(ink, 'u_line'), 1);
    gl.uniform1f(u(ink, 'u_step'), step);
    gl.uniform3f(u(ink, 'u_ahead'), ...view.ahead);
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const out = document.createElement('canvas');
    out.width = w / 2;
    out.height = h / 2;
    const c = out.getContext('2d')!;
    c.imageSmoothingQuality = 'high';
    c.drawImage(canvas, 0, 0, w / 2, h / 2);
    for (const t of tex) gl.deleteTexture(t);
    gl.deleteRenderbuffer(depth);
    gl.deleteFramebuffer(fb);
    return out;
  };
}

/** A sheet of blueprint paper on the page, and the pens. */
export async function paper(): Promise<ReturnType<typeof pens>> {
  await document.fonts.load('30px Electrolize');
  const page = document.createElement('canvas');
  page.width = W;
  page.height = H;
  document.body.append(page);
  const c = page.getContext('2d')!;
  c.fillStyle = PAPER;
  c.fillRect(0, 0, W, H);
  c.strokeStyle = 'rgba(120, 170, 230, 0.10)';
  for (let x = 0; x <= W; x += 50) for (const [a, b, d, e] of [[x, 0, x, H], [0, x, W, x]]) { c.lineWidth = x % 250 ? 1 : 2.4; c.beginPath(); c.moveTo(a, b); c.lineTo(d, e); c.stroke(); }
  c.strokeStyle = LINE;
  c.lineWidth = 4;
  c.strokeRect(40, 40, W - 80, H - 80);
  return pens(c);
}

export function pens(c: CanvasRenderingContext2D) {
  const text = (s: string, x: number, y: number, size = 26, colour = LINE, align: CanvasTextAlign = 'left'): void => {
    c.font = `${size}px Electrolize`;
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.lineWidth = 7;
    c.strokeStyle = PAPER;
    c.strokeText(s, x, y);
    c.fillStyle = colour;
    c.fillText(s, x, y);
  };
  const stroke = (points: readonly (readonly [number, number])[], colour = FAINT, width = 2, dash: number[] = []): void => {
    c.strokeStyle = colour;
    c.lineWidth = width;
    c.setLineDash(dash);
    c.beginPath();
    points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.stroke();
    c.setLineDash([]);
  };
  /** A measured line and what it measures. */
  const measure = (x0: number, y0: number, x1: number, y1: number, label: string): void => {
    // The line stops short of its figures.
    c.font = '26px Electrolize';
    const a = Math.atan2(y1 - y0, x1 - x0), flat = Math.abs(x1 - x0) > Math.abs(y1 - y0), long = Math.hypot(x1 - x0, y1 - y0);
    const gap = Math.min(0.5, ((flat ? c.measureText(label).width : 26) / 2 + 12) / long);
    for (const [p, q] of [[0, 0.5 - gap], [0.5 + gap, 1]]) stroke([[x0 + (x1 - x0) * p, y0 + (y1 - y0) * p], [x0 + (x1 - x0) * q, y0 + (y1 - y0) * q]], LINE, 2);
    for (const [x, y, s] of [[x0, y0, 1], [x1, y1, -1]]) stroke([[x + s * Math.cos(a - 0.4) * 16, y + s * Math.sin(a - 0.4) * 16], [x, y], [x + s * Math.cos(a + 0.4) * 16, y + s * Math.sin(a + 0.4) * 16]], LINE, 2);
    if (flat) text(label, (x0 + x1) / 2, y0, 26, LINE, 'center');
    else text(label, (x0 + x1) / 2, (y0 + y1) / 2, 26, LINE, 'center');
  };
  const callout = (label: string, tx: number, ty: number, x: number, y: number, colour = LINE, align: CanvasTextAlign = 'center'): void => {
    stroke([[tx, ty + (y > ty ? 18 : -18)], [x, y]], colour === NOTE ? NOTE : FAINT, 2);
    c.fillStyle = colour;
    c.beginPath();
    c.arc(x, y, 5, 0, 7);
    c.fill();
    text(label, tx, ty, 26, colour, align);
  };
  /** Lays a drawing down with its middle at a point. */
  const lay = (picture: HTMLCanvasElement, x: number, y: number): void => c.drawImage(picture, x - picture.width / 2, y - picture.height / 2);
  return { c, text, stroke, measure, callout, lay };
}
