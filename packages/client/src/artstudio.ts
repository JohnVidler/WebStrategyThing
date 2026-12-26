import { Graphics, Sprite, type Renderer } from 'pixi.js';
import { drawLook, lookOf } from './art';
import { pictureUrl } from './gfx/picture';

/** Class art is drawn at this many pixels per tile, then scaled. */
export const TEX = 32;
/** Sprite textures are rasterised at this multiple of TEX, so zooming in stays sharp. */
export const TEX_RESOLUTION = 2;

/**
 * A class's picture as a data URL, twice as many px as it is to be shown at (`gfx/picture.ts`; without WebGL2 the flat art).
 * `scaleFor` gets the picture's natural size, at `TEX` px to a tile, and returns the scale to draw it at.
 */
export async function renderClassImage(
  renderer: Renderer,
  parts: readonly string[],
  colour: number,
  scaleFor: (width: number, height: number) => number,
): Promise<string> {
  const made = await pictureUrl(parts, colour, (w, h) => scaleFor(w * TEX, h * TEX) * TEX, `s${scaleFor(TEX, TEX)},${scaleFor(TEX * 4, TEX * 4)}`);
  if (made !== undefined) return made;
  const g = new Graphics();
  drawLook(g, lookOf(parts), colour, TEX, true);
  // A big enlargement needs a finer texture to stay sharp (the image is extracted at 2x), within a sane texture size.
  const wanted = scaleFor(g.width, g.height);
  const resolution = Math.max(4, Math.min(Math.ceil(2 * wanted), Math.floor(2048 / Math.max(g.width, g.height, 1))));
  const tex = renderer.generateTexture({ target: g, resolution });
  g.destroy();
  const sprite = new Sprite(tex);
  sprite.scale.set(scaleFor(sprite.width, sprite.height));
  try {
    return await renderer.extract.base64({ target: sprite, resolution: 2 });
  } finally {
    sprite.destroy();
    tex.destroy(true);
  }
}
