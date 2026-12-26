/**
 * The drop pod seen in a match: the same 3D model the menu's mothership carries (`mothership/pod.ts`), drawn in Pixi's
 * own graphics context into a small texture and shown as one sprite. `dropPod.ts` says where it is and draws what goes under it (the landing mark,
 * its shadow, dust and flames). It lives only while a pod is on the screen; without WebGL2 `dropPod.ts` draws a flat one.
 */
import { ExternalSource, Sprite, Texture, type Renderer, type WebGLRenderer } from 'pixi.js';
import type { PodLayout } from './dropPod';
import { pixiHost } from './gfx/shared';
import { POD_LEN } from './mothership/pod';
import { createDropPod, type ShipView } from './mothership/ship';

/** The picture grows in steps this big, px, so it is not made anew for every little change of size. */
const STEP = 96;
const MOST = 2048;
/** Room round the pod for its lamps and for leaning over, as shares of its length. */
const ROOM_X = 1.5;
const ROOM_Y = 1.15;
/** Height of the camera above the pod in its own pixels: near enough for its walls to show. */
const CAMERA = 900;

const stepped = (px: number): number => Math.min(MOST, Math.ceil(px / STEP) * STEP);

export class DropPodView {
  readonly sprite = new Sprite();
  /** The picture as Pixi sees it; made with the first frame. */
  private source: ExternalSource | undefined;

  static create(renderer: Renderer): DropPodView | undefined {
    const host = pixiHost(renderer);
    const ship = host && createDropPod(host);
    return ship && new DropPodView(ship, renderer as WebGLRenderer);
  }

  private constructor(private readonly ship: ShipView, private readonly renderer: WebGLRenderer) {
    this.sprite.anchor.set(0.5);
  }

  /** False once the browser has taken its graphics away. */
  get ok(): boolean {
    return !this.ship.lost;
  }

  /** Draws the pod where `L` says. `lamps`: whether its running lights are lit. */
  draw(L: PodLayout, lamps: boolean): void {
    const w = stepped(L.len * ROOM_X), h = stepped(L.len * ROOM_Y);
    this.ship.draw(w, h, { x: 0, y: 0, heading: L.sway, roll: L.lean, scale: L.len / POD_LEN, camera: CAMERA }, { engines: L.flight.throttle, beacons: lamps ? 'steady' : 'off' });
    const { picture, pictureWidth: width, pictureHeight: height } = this.ship;
    if (!picture) return;
    if (!this.source) {
      this.source = new ExternalSource({ resource: picture, renderer: this.renderer, width, height });
      this.sprite.texture = new Texture({ source: this.source, dynamic: true });
    } else if (this.source.resource !== picture) this.source.updateGPUTexture(picture, width, height);
    this.sprite.position.set(L.px, L.py);
    // Row 0 of a framebuffer's texture is the bottom of the picture.
    this.sprite.scale.set(w / width, -h / height);
    this.sprite.alpha = L.alpha;
  }

  dispose(): void {
    this.sprite.destroy();
    this.source?.destroy();
    this.ship.dispose();
  }
}
