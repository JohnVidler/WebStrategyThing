// Looks at a tutorial mission in a real browser: `MISSION=2 node scripts/match-shots.mjs OUT_DIR scripts/tutorial/look.mjs`
// opens it on a throwaway server, and photographs the start and the first minute with nobody playing. A mission's own play
// (real clicks, Chrome only) goes in a scenario that imports `open` and `hands` from here.
import { readdirSync } from 'node:fs';

/** Opens campaigns/training level `n` in place of the free match `match-shots` would start, and presses Start (unless `start` is false). */
export async function open(api, n, { start = true } = {}) {
  const level = readdirSync(new URL('../../campaigns/training/maps/', import.meta.url)).find((f) => f.startsWith(`${String(n).padStart(2, '0')}-`))?.slice(0, -5);
  if (!level) throw new Error(`no mission ${n}`);
  const real = globalThis.fetch;
  globalThis.fetch = (url, init) => real(url, init?.method === 'POST' ? { ...init, body: JSON.stringify({ mode: 'campaign', campaign: 'training', level, index: n - 1 }) } : init);
  await api.match('ignored', '&campaign=training');
  globalThis.fetch = real;
  if (!start) return;
  for (let i = 0; i < 75; i++) {
    if (await api.js(`(() => { const b = document.querySelector('#mission-start:not(:disabled)'); b?.click(); return !!b; })()`)) return;
    await api.sleep(200);
  }
  throw new Error('no Start button');
}

/** The player's hands: real mouse events at map tiles, or on the middle of a page element (Chrome only). */
export function hands({ js, cdp, sleep }) {
  const mouse = (type, x, y, button = 'none', extra = {}) => cdp('Input.dispatchMouseEvent', { type, x, y, button, buttons: button === 'left' ? 1 : button === 'right' ? 2 : 0, clickCount: type === 'mouseMoved' ? 0 : 1, ...extra });
  const tile = (x, y) => js(`(() => { const r = game.internals.renderer, p = r.tileToScreen(${x} + 0.5, ${y} + 0.5), b = [...document.querySelectorAll('canvas')].map((c) => c.getBoundingClientRect()).reduce((p, q) => (q.width * q.height > p.width * p.height ? q : p)); return [p.x + b.x, p.y + b.y]; })()`);
  const press = async (x, y, button = 'left') => {
    await mouse('mouseMoved', x, y);
    await mouse('mousePressed', x, y, button);
    await mouse('mouseReleased', x, y, button);
    await sleep(150);
  };
  return {
    mouse,
    tile,
    click: async (x, y, button) => press(...(await tile(x, y)), button),
    box: async (x0, y0, x1, y1) => {
      const a = await tile(x0, y0), b = await tile(x1, y1);
      await mouse('mouseMoved', ...a);
      await mouse('mousePressed', ...a, 'left');
      for (let i = 1; i <= 5; i++) await mouse('mouseMoved', a[0] + ((b[0] - a[0]) * i) / 5, a[1] + ((b[1] - a[1]) * i) / 5, 'left');
      await mouse('mouseReleased', ...b, 'left');
      await sleep(150);
    },
    /** Clicks (or with `hover`, only points at) the first element matching the selector, optionally the one holding `text`. */
    ui: async (selector, { text = '', hover = false } = {}) => {
      const at = await js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find((n) => n.offsetParent && n.textContent.includes(${JSON.stringify(text)})); if (!e) return null; const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
      if (!at) throw new Error(`nothing on screen matches ${selector} "${text}"`);
      if (hover) await mouse('mouseMoved', ...at);
      else await press(...at);
      await sleep(150);
    },
    /** Waits until the page's text holds `text` (an objective, a line in Comms), up to `seconds`. */
    until: async (text, seconds = 30) => {
      for (let i = 0; i < seconds * 5; i++) {
        if (await js(`document.body.innerText.toLowerCase().includes(${JSON.stringify(text.toLowerCase())})`)) return;
        await sleep(200);
      }
      throw new Error(`waited ${seconds} s for "${text}"`);
    },
  };
}

export default async function look(api) {
  const { sleep, shot } = api;
  await open(api, Number(process.env.MISSION ?? 1));
  for (const [name, wait] of [['start', 1500], ['early', 8000], ['minute', 50000]]) {
    await sleep(wait);
    await shot(name);
  }
}
