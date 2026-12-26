/**
 * The drop pod seen in a match: the same 3D model the menu's mothership carries (`mothership/pod.ts`), drawn on a small
 * canvas of its own and shown as one sprite. `dropPod.ts` says where it is and draws what goes under it (the landing mark,
 * its shadow, dust and flames). It lives only while a pod is on the screen; without WebGL2 `dropPod.ts` draws a flat one.
 */
import { CanvasSource, Sprite, Texture } from 'pixi.js';
import type { PodLayout } from './dropPod';
import { POD_LEN } from './mothership/pod';
import { createDropPod, type ShipView } from './mothership/ship';

/** The canvas grows in steps this big, px, so it is not made anew for every little change of size. */
const STEP = 96;
const MOST = 2048;
/** Room round the pod for its lamps and for leaning over, as shares of its length. */
const ROOM_X = 1.5;
const ROOM_Y = 1.15;
/** Height of the camera above the pod in its own pixels: near enough for its walls to show. */
const CAMERA = 900;

const stepped = (px: number): number => Math.min(MOST, Math.ceil(px / STEP) * STEP);

export class DropPodView {
  readonly sprite: Sprite;
  private readonly texture: Texture;

  static create(): DropPodView | undefined {
    const ship = createDropPod();
    return ship && new DropPodView(ship);
  }

  private constructor(private readonly ship: ShipView) {
    // Dynamic, so the sprite follows when the canvas changes size.
    this.texture = new Texture({ source: new CanvasSource({ resource: ship.canvas }), dynamic: true });
    this.sprite = new Sprite(this.texture);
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
    this.texture.source.update();
    this.sprite.position.set(L.px, L.py);
    this.sprite.setSize(w, h);
    this.sprite.alpha = L.alpha;
  }

  dispose(): void {
    this.sprite.destroy();
    this.texture.destroy(true);
    this.ship.dispose();
  }
}
