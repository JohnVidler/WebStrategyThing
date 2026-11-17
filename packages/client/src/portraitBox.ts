/*
 * An NPC portrait for the comms boxes, the briefing player and the editor previews. A portrait is only ever a reference the engine
 * accepted (`cleanPortrait`): an image in the campaign's images folder (same origin, the campaign images route) or a shipped
 * portrait. Anything else, a missing portrait, or a picture that fails to load shows the CRT static instead (`crtStatic.ts`).
 * The client never fetches a third-party address.
 */
import { cleanPortrait, isEnginePortrait } from '@wst/engine';
import { CrtScreen } from './crtStatic';

/** Where a portrait reference is fetched from, or undefined when it is not a safe reference (or there is no campaign to fetch it from). */
export function portraitUrl(ref: string | undefined, apiBase: string, campaign: string | undefined): string | undefined {
  const safe = cleanPortrait(ref);
  if (!safe) return undefined;
  if (isEnginePortrait(safe)) return `/portraits/${encodeURIComponent(safe)}.png`;
  return campaign ? `${apiBase}/campaigns/${encodeURIComponent(campaign)}/images/${encodeURIComponent(safe)}` : undefined;
}

export type PortraitUrl = (ref: string | undefined) => string | undefined;

/** A framed portrait: the picture when there is one that loads, else the static. Call `show` each time the speaker changes. */
export class PortraitBox {
  readonly el: HTMLDivElement;
  private readonly crt = new CrtScreen();
  private readonly img: HTMLImageElement;

  constructor(private readonly url: PortraitUrl) {
    this.el = document.createElement('div');
    this.el.className = 'portrait-box';
    this.img = document.createElement('img');
    this.img.alt = '';
    this.img.className = 'portrait-img';
    this.img.hidden = true;
    this.img.onerror = () => this.fallback();
    this.img.onload = () => {
      this.img.hidden = false;
      this.crt.el.hidden = true;
      this.crt.stop();
    };
    this.el.append(this.crt.el, this.img);
  }

  show(ref: string | undefined): void {
    const url = this.url(ref);
    if (!url) return this.fallback();
    // The static shows until the picture is there.
    this.img.hidden = true;
    this.crt.el.hidden = false;
    this.crt.start();
    this.img.src = url;
  }

  /** Stops the static's timer (the box is being hidden). */
  hide(): void {
    this.crt.stop();
  }

  private fallback(): void {
    this.img.hidden = true;
    this.img.removeAttribute('src');
    this.crt.el.hidden = false;
    this.crt.start();
  }
}
