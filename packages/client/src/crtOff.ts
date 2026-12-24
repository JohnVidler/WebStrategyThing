/**
 * A CRT switching off: a white sheet fills the screen, collapses to a bright horizontal line, the line shrinks to a
 * glowing dot, and the dot dies. It is a full-screen flash, so callers must check `flashesAllowed()` first.
 * `covered` runs on the first frame, while the sheet hides everything: swap the screen behind it there.
 */
const LINE_MS = 380;
const DOT_MS = 300;
const FADE_MS = 420;

export async function crtOff(covered: () => void): Promise<void> {
  const sheet = document.createElement('div');
  sheet.id = 'crt-off';
  sheet.setAttribute('aria-hidden', 'true');
  document.body.append(sheet);
  covered();
  try {
    const keep = { fill: 'forwards' } as const;
    // The picture collapses to a line along the middle...
    await sheet.animate(
      [
        { width: '100vw', height: '100vh', boxShadow: '0 0 0 0 rgba(255, 255, 255, 0)' },
        { width: '100vw', height: '3px', boxShadow: '0 0 26px 8px rgba(190, 220, 255, 0.85)' },
      ],
      { duration: LINE_MS, easing: 'cubic-bezier(0.6, 0, 0.9, 0.5)', ...keep },
    ).finished;
    // ...the line shrinks to a dot...
    await sheet.animate(
      [
        { width: '100vw', height: '3px', borderRadius: '0px', boxShadow: '0 0 26px 8px rgba(190, 220, 255, 0.85)' },
        { width: '8px', height: '8px', borderRadius: '50%', boxShadow: '0 0 34px 14px rgba(190, 220, 255, 0.95)' },
      ],
      { duration: DOT_MS, easing: 'cubic-bezier(0.5, 0, 0.9, 0.4)', ...keep },
    ).finished;
    // ...and the dot goes out.
    await sheet.animate(
      [
        { width: '8px', height: '8px', borderRadius: '50%', opacity: 1, scale: 1, boxShadow: '0 0 34px 14px rgba(190, 220, 255, 0.95)' },
        { width: '8px', height: '8px', borderRadius: '50%', opacity: 0, scale: 0.2, boxShadow: '0 0 10px 2px rgba(190, 220, 255, 0)' },
      ],
      { duration: FADE_MS, easing: 'ease-out', ...keep },
    ).finished;
  } catch {
    // An animation cancelled by the page leaving: just clean up.
  } finally {
    sheet.remove();
  }
}
