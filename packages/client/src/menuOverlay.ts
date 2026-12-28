/**
 * The still part of the menu backdrop's CRT look: a vignette, and scanlines that are faint in the middle and strongest at the
 * edges. It is painted once into a canvas with one pixel per screen pixel, and again only when the size or the pixel ratio
 * changes. As CSS gradients it was drawn anew for every frame of the moving picture under it, which took most of the frame
 * where the browser draws pages without a graphics card. The rolling band stays in style.css (`.menu-bg-crt::after`).
 */

/** One dark line, `LINE` CSS px thick, every `PITCH`. */
const PITCH = 3;
const LINE = 1;
/** Wait this long after the last change of size before painting again, ms; the old picture is stretched meanwhile. */
const SETTLE_MS = 150;

/** The dark rows of a picture `rows` device pixels high, as [first row, how many]: those whose middle lies on a line. */
export function scanRows(rows: number, ratio: number): [number, number][] {
  const runs: [number, number][] = [];
  for (let y = 0; y < rows; y++) {
    if (((y + 0.5) / ratio) % PITCH >= LINE) continue;
    const last = runs[runs.length - 1];
    if (last && last[0] + last[1] === y) last[1]++;
    else runs.push([y, 1]);
  }
  return runs;
}

/** Fills the picture with an ellipse that reaches its corners: `inner` up to the share `from` of the way out, then blending to `outer`. */
function fillEllipse(ctx: CanvasRenderingContext2D, w: number, h: number, from: number, inner: string, outer: string): void {
  const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.SQRT2);
  shade.addColorStop(from, inner);
  shade.addColorStop(1, outer);
  ctx.save();
  ctx.setTransform(w / 2, 0, 0, h / 2, w / 2, h / 2);
  ctx.fillStyle = shade;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

function paint(cv: HTMLCanvasElement, w: number, h: number, ratio: number): void {
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  for (const [y, n] of scanRows(h, ratio)) ctx.fillRect(0, y, w, n);
  ctx.globalCompositeOperation = 'destination-in';
  fillEllipse(ctx, w, h, 0.35, 'rgba(0, 0, 0, 0.12)', '#000');
  // The vignette lies under the lines.
  ctx.globalCompositeOperation = 'destination-over';
  fillEllipse(ctx, w, h, 0.3, 'rgba(4, 6, 10, 0)', 'rgba(4, 6, 10, 0.75)');
}

/** Puts the overlay in `layer` (which fills the backdrop) and keeps it in step with the layer's size and the pixel ratio. */
export function startMenuOverlay(layer: HTMLElement): void {
  const cv = document.createElement('canvas');
  layer.prepend(cv);
  let timer: number | undefined;
  const update = (again = false): void => {
    timer = undefined;
    const ratio = window.devicePixelRatio || 1;
    const w = Math.ceil(layer.clientWidth * ratio), h = Math.ceil(layer.clientHeight * ratio);
    if (!w || !h) return; // hidden: it is painted when it shows again
    if (again || cv.width !== w || cv.height !== h) paint(cv, w, h, ratio);
    // Exactly one picture pixel to a screen pixel, or the lines would beat.
    cv.style.width = `${w / ratio}px`;
    cv.style.height = `${h / ratio}px`;
  };
  const changed = (): void => {
    cv.style.width = cv.style.height = '100%';
    window.clearTimeout(timer);
    timer = window.setTimeout(() => update(true), SETTLE_MS);
  };
  /** The query only matches the ratio it was made for, so each change needs a new one. */
  const watchRatio = (): void => {
    window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`).addEventListener('change', () => {
      changed();
      watchRatio();
    }, { once: true });
  };
  update();
  let seen = `${layer.clientWidth} ${layer.clientHeight}`;
  new ResizeObserver(() => {
    const now = `${layer.clientWidth} ${layer.clientHeight}`;
    if (now === seen || !layer.clientWidth) return; // as it was, or hidden
    seen = now;
    if (cv.style.width) changed();
    else update();
  }).observe(layer);
  watchRatio();
  // The browser may drop a canvas's picture with the graphics context.
  cv.addEventListener('contextrestored', () => update(true));
}
