/**
 * Drawing inside another renderer's WebGL2 context (Pixi's): pictures go into textures of our own, which it shows with no
 * copy between contexts. All our GL work there lies between `begin` and `release`, outside the other renderer's own render.
 */
import type { Renderer, WebGLRenderer } from 'pixi.js';

/** Whose context it is. */
export interface GlHost {
  readonly gl: WebGL2RenderingContext;
  /** Makes it forget what it believes is bound and set (Pixi's `renderer.resetState`). */
  resetState(): void;
}

/** A Pixi WebGL2 renderer as a host; undefined for any other. */
export function pixiHost(renderer: Renderer): GlHost | undefined {
  const r = renderer as WebGLRenderer;
  if (r.name !== 'webgl' || r.context.webGLVersion !== 2) return undefined;
  return { gl: r.gl as WebGL2RenderingContext, resetState: () => r.resetState() };
}

/** The texture units our shaders read: nothing else of the other renderer's may be left on them while we draw. */
const UNITS = 2;

/** Hands the context back: nothing of ours stays bound, and what the host does not reset by itself is as it was. */
export function yieldContext(host: GlHost): void {
  const { gl } = host;
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  gl.useProgram(null);
  for (let i = UNITS - 1; i >= 0; i--) {
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindRenderbuffer(gl.RENDERBUFFER, null);
  gl.disable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LESS);
  gl.depthMask(true);
  host.resetState();
}

/**
 * `count` pictures of one size. Drawing goes into one multisampled target with one depth buffer, and `resolve` puts it
 * into a picture's texture. Colour is premultiplied by alpha, as on a canvas; row 0 is the bottom of the picture.
 */
export class SharedTargets {
  readonly textures: WebGLTexture[] = [];
  width = 0;
  height = 0;
  private readonly target: WebGLFramebuffer;
  private readonly resolvers: WebGLFramebuffer[] = [];
  private colour: WebGLRenderbuffer | null = null;
  private depth: WebGLRenderbuffer | null = null;
  private samples = -1;

  constructor(private readonly host: GlHost, private readonly count: number) {
    const { gl } = host;
    this.target = gl.createFramebuffer();
    for (let i = 0; i < count; i++) this.resolvers.push(gl.createFramebuffer());
  }

  /** Puts the context in the state our drawing expects, whatever the host left. */
  begin(): void {
    const { gl } = this.host;
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.blendEquation(gl.FUNC_ADD);
    // The host's sampler objects would override our textures' own settings, the shadow map's compare mode among them.
    for (let i = 0; i < UNITS; i++) gl.bindSampler(i, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  }

  /** The framebuffer to draw into, made `width` x `height` px. New textures replace the old when the size changes. */
  framebuffer(width: number, height: number): WebGLFramebuffer {
    if (width === this.width && height === this.height) return this.target;
    const { gl } = this.host;
    this.free();
    this.width = width;
    this.height = height;
    if (this.samples < 0) this.samples = Math.min(4, (gl.getParameter(gl.MAX_SAMPLES) as number) || 0);
    const buffer = (format: number): WebGLRenderbuffer => {
      const b = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, b);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, format, width, height);
      return b;
    };
    this.colour = buffer(gl.RGBA8);
    this.depth = buffer(gl.DEPTH_COMPONENT24);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.colour);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depth);
    for (let i = 0; i < this.count; i++) {
      const t = gl.createTexture();
      this.textures[i] = t;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.resolvers[i]);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    return this.target;
  }

  /** Puts what has been drawn into picture `i`; the target's own contents are then thrown away. */
  resolve(i: number): void {
    const { gl } = this.host;
    const { width, height } = this;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.target);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.resolvers[i]);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
  }

  release(): void {
    yieldContext(this.host);
  }

  private free(): void {
    const { gl } = this.host;
    for (const t of this.textures) gl.deleteTexture(t);
    this.textures.length = 0;
    if (this.colour) gl.deleteRenderbuffer(this.colour);
    if (this.depth) gl.deleteRenderbuffer(this.depth);
    this.colour = this.depth = null;
  }

  dispose(): void {
    const { gl } = this.host;
    this.free();
    gl.deleteFramebuffer(this.target);
    for (const f of this.resolvers) gl.deleteFramebuffer(f);
    this.width = this.height = 0;
  }
}
