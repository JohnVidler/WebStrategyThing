/**
 * The review page (`review.html`): draws one sheet, picked by the URL (`?sheet=NAME&ppt=48&tilt=0.35&day=1&w=960&h=640`).
 * A sheet is a file in `./sheets/` whose default export is a `Sheet`; the file's name is the sheet's name.
 * `scripts/gfx-shots.mjs` screenshots it.
 */
import { GfxScene, project, type Camera, type Instance } from './scene';

export interface SheetContext {
  /** Add models here. One scene serves every view. */
  readonly scene: GfxScene;
  readonly ppt: number;
  readonly tilt: number;
  readonly day: number;
  readonly width: number;
  readonly height: number;
  /** Draws the instances as seen by `camera` into the rectangle of the page (px). */
  view(left: number, top: number, width: number, height: number, camera: Camera, instances: readonly Instance[], day?: number): void;
  /** A text label centred on a page point. */
  label(left: number, top: number, text: string): void;
  /** A label on a world point (tiles) of a view that fills the page. */
  labelAt(camera: Camera, x: number, y: number, z: number, text: string): void;
}

export type Sheet = (context: SheetContext) => void;

declare global {
  interface Window {
    __ready?: boolean;
    __error?: string;
  }
}

const sheets = import.meta.glob<Sheet>('./sheets/*.ts', { import: 'default' });

async function show(): Promise<void> {
  const query = new URLSearchParams(location.search);
  const number = (name: string, fallback: number): number => (query.has(name) ? Number(query.get(name)) : fallback);
  const name = query.get('sheet') ?? '';
  const load = sheets[`./sheets/${name}.ts`];
  if (!load) throw new Error(`no sheet "${name}"; there are: ${Object.keys(sheets).map((k) => k.slice(9, -3)).join(', ')}`);
  const width = number('w', 960), height = number('h', 640);
  const page = document.createElement('canvas');
  page.width = width;
  page.height = height;
  page.style.cssText = `position:absolute;left:0;top:0;width:${width}px;height:${height}px`;
  document.body.append(page);
  const paper = page.getContext('2d')!;
  const scene = GfxScene.create();
  if (!scene) throw new Error('no WebGL2');
  const label = (left: number, top: number, text: string): void => {
    const div = document.createElement('div');
    div.className = 'label';
    div.textContent = text;
    div.style.left = `${left}px`;
    div.style.top = `${top}px`;
    document.body.append(div);
  };
  const sheet = await load();
  sheet({
    scene,
    ppt: number('ppt', 48),
    tilt: number('tilt', 0.35),
    day: number('day', 1),
    width,
    height,
    view(left, top, w, h, camera, instances, day) {
      scene.draw(w, h, camera, instances, { day: day ?? number('day', 1), time: number('time', 0) });
      paper.drawImage(scene.canvas, left, top, w, h);
    },
    label,
    labelAt(camera, x, y, z, text) {
      label(...project(camera, width, height, x, y, z), text);
    },
  });
  const failed = scene.lost;
  if (failed) throw new Error('the graphics context was lost');
}

show().then(
  () => requestAnimationFrame(() => requestAnimationFrame(() => (window.__ready = true))),
  (err: unknown) => {
    window.__error = err instanceof Error ? (err.stack ?? err.message) : String(err);
    document.body.append(window.__error);
  },
);
