import { Geometry, GlProgram, Mesh, Shader, UniformGroup } from 'pixi.js';
import type { Texture } from 'pixi.js';
import { FOG_COLOUR, FOG_EDGE_MIST, FOG_RIM_ALPHA, FOG_SEEN_ALPHA, MIST_FOG_COLOUR } from './fogmap';

/**
 * The fog drawn by the graphics card from the small field picture (`fogFieldImage`). The picture is stretched with linear
 * filtering and the shader cuts the edge of your view where the smooth "in view" value crosses one half, anti-aliased to
 * about a screen pixel using the screen-space derivative. That gives a true contour: as sharp as the screen allows at any
 * zoom, curved rather than blocky, with a thin dark rim and a fine pale contour line along it.
 */

const VERTEX = `#version 300 es
precision highp float;
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
}
`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 finalColor;
uniform sampler2D uField;
uniform vec3 uFogColour;
uniform vec3 uLineColour;
uniform float uSeen;
uniform float uRim;
uniform float uMist;
uniform float uMistEdge;
uniform float uSpectate;
uniform vec2 uSize;
uniform float uLine;

void main() {
  // Smoothstepped blend between tile centres: the contour is curved instead of made of straight bilinear facets.
  vec2 t = vUV * uSize - 0.5;
  vec2 ti = floor(t);
  vec2 tf = t - ti;
  tf = mix(tf, tf * tf * (3.0 - 2.0 * tf), 0.25);
  vec3 f = texture(uField, (ti + tf + 0.5) / uSize).rgb;
  float V = f.r;
  float K = f.g;
  float D = f.b;
  // Half the width of the cut in field units: one screen pixel (from how fast the field changes), widened in mist.
  float fwV = max(fwidth(V), 0.0005);
  float fwK = max(fwidth(K), 0.0005);
  float eV = mix(fwV * 0.9, uMistEdge, uMist);
  float eK = mix(fwK * 0.9, uMistEdge, uMist);
  float inView = smoothstep(0.5 - eV, 0.5 + eV, V);
  float known = smoothstep(0.5 - eK, 0.5 + eK, K);
  float dark = mix(D, uSeen, known);
  // A dark rim hugging the outside of the lit area, about 12 screen pixels wide whatever the zoom.
  float outside = clamp((0.5 - V) / (fwV * 12.0), 0.0, 1.0);
  dark += uRim * (1.0 - outside) * (1.0 - outside) * (1.0 - inView) * (1.0 - dark) * step(0.001, V);
  float a = dark * (1.0 - inView) * uSpectate;
  // Contour lines in the shield style: a soft core line about 3.5 screen pixels wide with a glow fading away from it (further on the
  // lit side, a hair on the dark side). Kept low in contrast so it sits in the ground rather than on top of it.
  float dV = abs(V - 0.5) / fwV;
  float dK = abs(K - 0.5) / fwK;
  float coreV = 1.0 - smoothstep(1.0, 2.0, dV);
  float glowV = exp(-dV / (V > 0.5 ? 6.0 : 2.5)) * (V > 0.5 ? 1.0 : 0.5);
  float coreK = 1.0 - smoothstep(1.0, 2.0, dK);
  float glowK = exp(-dK / (K > 0.5 ? 5.0 : 2.5)) * (K > 0.5 ? 1.0 : 0.5);
  float lv = 1.0 - (1.0 - coreV * 0.4) * (1.0 - glowV * 0.17);
  float lk = (1.0 - (1.0 - coreK * 0.4) * (1.0 - glowK * 0.17)) * 0.6;
  float la = clamp(max(lv, lk) * uLine * (1.0 - uMist), 0.0, 1.0);
  vec3 rgb = uLineColour * la + uFogColour * a * (1.0 - la);
  finalColor = vec4(rgb, la + a * (1.0 - la));
}
`;

export interface FogMeshState {
  mist: number;
  spectating: boolean;
  /** Draw the fine contour lines. */
  lines: boolean;
}

export class FogMesh {
  readonly mesh: Mesh<Geometry, Shader>;
  private readonly uniforms: UniformGroup;
  private readonly shader: Shader;
  private tilesW = 0;
  private tilesH = 0;

  constructor(texture: Texture) {
    this.uniforms = new UniformGroup({
      uFogColour: { value: new Float32Array(FOG_COLOUR.map((c) => c / 255)), type: 'vec3<f32>' },
      uLineColour: { value: new Float32Array([0.42, 0.56, 0.68]), type: 'vec3<f32>' },
      uSeen: { value: FOG_SEEN_ALPHA, type: 'f32' },
      uRim: { value: FOG_RIM_ALPHA, type: 'f32' },
      uMist: { value: 0, type: 'f32' },
      uMistEdge: { value: FOG_EDGE_MIST, type: 'f32' },
      uSpectate: { value: 1, type: 'f32' },
      uLine: { value: 1, type: 'f32' },
      uSize: { value: new Float32Array([1, 1]), type: 'vec2<f32>' },
    });
    const shader = (this.shader = new Shader({
      glProgram: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT, name: 'fog-contour' }),
      resources: { uField: texture.source, fogUniforms: this.uniforms },
    }));
    const geometry = new Geometry({
      attributes: { aPosition: new Float32Array(8), aUV: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]) },
      indexBuffer: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    this.mesh = new Mesh({ geometry, shader });
  }

  /** Sets the quad to cover `width` x `height` tiles (the mesh is scaled to pixels by its owner). */
  setSize(width: number, height: number): void {
    if (width === this.tilesW && height === this.tilesH) return;
    this.tilesW = width;
    this.tilesH = height;
    this.uniforms.uniforms.uSize = new Float32Array([width, height]);
    this.uniforms.update();
    const pos = this.mesh.geometry.getBuffer('aPosition')!;
    pos.data = new Float32Array([0, 0, width, 0, width, height, 0, height]);
    pos.update();
  }

  setTexture(texture: Texture): void {
    this.shader.resources.uField = texture.source;
  }

  update(state: FogMeshState): void {
    const u = this.uniforms.uniforms;
    const m = Math.min(1, Math.max(0, state.mist));
    const fog = u.uFogColour as Float32Array;
    for (let i = 0; i < 3; i++) fog[i] = (FOG_COLOUR[i] + (MIST_FOG_COLOUR[i] - FOG_COLOUR[i]) * m) / 255;
    u.uMist = m;
    u.uSpectate = state.spectating ? 0.55 : 1;
    u.uLine = state.lines ? 1 : 0;
    u.uRim = FOG_RIM_ALPHA * (1 - m * 0.7);
    this.uniforms.update();
  }
}
