/*
 * What the game stores and sends, in plain words: shown once on a first visit (onboarding.ts) and always on the Player
 * screen. It must stay true: change it with anything that stores or sends more, and raise NOTICE_VERSION if that is
 * something players should be told about again.
 */
const SEEN_KEY = 'wst-data-notice';
const NOTICE_VERSION = 1;

/** The player has seen the notice as it now stands. */
export function noticeSeen(): boolean {
  try {
    return Number(localStorage.getItem(SEEN_KEY)) >= NOTICE_VERSION;
  } catch {
    return false;
  }
}

export function markNoticeSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, String(NOTICE_VERSION));
  } catch {
    // storage unavailable: shown again next time
  }
}

/** Dev builds: the next menu visit is a first visit again (the name and key stay). */
export function resetNotice(): void {
  try {
    localStorage.removeItem(SEEN_KEY);
  } catch {
    // storage unavailable: it was never remembered
  }
}

export const DATA_SUMMARY = 'There is no account, advertising or tracking. Your name, settings, designs and campaign progress are saved in this browser.';

export const DATA_DETAILS = `<ul class="data-list">
  <li><b>In this browser:</b> your name, settings, saved designs, campaign progress and, if you keep stats, your player code. Clearing this site's data in the browser removes them.</li>
  <li><b>While you play:</b> the game server gets your name, designs and orders, and other players see your name. It holds them only while the room is open. Like any website, it also sees your network address, which it uses to limit abuse.</li>
  <li><b>After a match:</b> where servers are linked, the result is kept in the match history. You are listed as Guest unless you choose to keep your stats.</li>
  <li><b>If you keep stats:</b> your name and results are stored under a scrambled form of your player code. You can delete them at any time under Player.</li>
  <li><b>Google Fonts:</b> the lettering is loaded from Google, which therefore sees your network address.</li>
</ul>`;
