/**
 * The screen glitch shared by the menu backdrop's camera cuts and the defeat screen: a short, stepped stutter
 * (a small shift and a colour change) played with the Web Animations API on the compositor. Brightness is kept
 * close to normal on purpose: a glitch that flashes bright is a shock.
 */
export const GLITCH_MS = 400;

const STEPS: Keyframe[] = [
  { translate: '0 0', filter: 'none' },
  { translate: '-22px 0', filter: 'hue-rotate(40deg) saturate(1.8) brightness(1.2)' },
  { translate: '26px 5px', filter: 'hue-rotate(-50deg) brightness(0.7)' },
  { translate: '-10px -4px', filter: 'saturate(2) contrast(1.3)' },
  { translate: '14px 0', filter: 'brightness(1.25)' },
  { translate: '0 0', filter: 'none' },
].map((k) => ({ ...k, easing: 'steps(1, end)' }));

/** Plays the glitch on `el` and returns the animation. */
export function glitch(el: Element): Animation {
  return el.animate(STEPS, { duration: GLITCH_MS });
}

const between = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
const bandSteps = (list: Keyframe[]): Keyframe[] => list.map((k) => ({ ...k, easing: 'steps(1, end)' }));

/**
 * Horizontal bands that flicker across `host` and sit on top of it for one glitch: this is the banding. A plain band is a pale
 * wash (`menu-bg-glitch-bar`, for the dark menu backdrop). A `live` band (`glitch-bar live`) instead re-colours whatever lies
 * beneath it (a backdrop filter: hue-shifted, over-saturated), so busy content shows colour-shifted slices.
 */
export function glitchBands(host: HTMLElement, count: number, live = false): void {
  for (let i = 0; i < count; i++) {
    const bar = document.createElement('div');
    bar.className = live ? 'glitch-bar live' : 'menu-bg-glitch-bar';
    bar.style.top = `${between(0, 95)}%`;
    bar.style.height = `${between(1, 9)}%`;
    if (live) bar.style.setProperty('--h', `${Math.round(between(-150, 150))}deg`);
    host.appendChild(bar);
    const shift = between(-60, 60);
    const [lo, hi, lo2, hi2] = live ? [0.7, 1, 0.5, 0.8] : [0.1, 0.35, 0.08, 0.25];
    bar
      .animate(
        bandSteps([
          { opacity: 0, transform: 'translateX(0)' },
          { opacity: between(lo, hi), transform: `translateX(${shift}px)` },
          { opacity: 0, transform: `translateX(${-shift}px)` },
          { opacity: between(lo2, hi2), transform: `translateX(${shift / 2}px)` },
          { opacity: 0, transform: 'translateX(0)' },
        ]),
        { duration: GLITCH_MS },
      )
      .onfinish = () => bar.remove();
  }
}

/**
 * A glitch that builds up over `ms`: a run of stutters on every target (and live bands over the page) that come closer
 * together, shift further and shift colour harder as the time goes by. A full-screen effect: check `flashesAllowed()` first.
 */
export function glitchBuildUp(targets: Element[], ms = 1000): Promise<void> {
  const pulses = 10;
  return new Promise((done) => {
    for (let i = 0; i < pulses; i++) {
      const severity = (i + 1) / pulses;
      window.setTimeout(() => {
        const amp = 8 + 70 * severity;
        const state = (): Keyframe => ({
          translate: `${between(-amp, amp)}px ${between(-amp / 6, amp / 6)}px`,
          filter: `hue-rotate(${between(-90, 90) * severity}deg) saturate(${1 + severity * 1.5}) brightness(${1 + (Math.random() - 0.5) * 0.5 * severity})`,
        });
        const frames = bandSteps([{ translate: '0 0', filter: 'none' }, state(), state(), state(), { translate: '0 0', filter: 'none' }]);
        for (const el of targets) el.animate(frames, { duration: 120 + 90 * severity });
        glitchBands(document.body, 1 + Math.round(4 * severity), true);
      }, (ms * i) / pulses);
    }
    window.setTimeout(done, ms);
  });
}
