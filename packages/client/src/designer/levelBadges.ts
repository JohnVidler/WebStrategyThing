import { locksDesign, locksScript, type Blueprint } from '@wst/engine';
import { esc } from './shared';

/** What a mission's own class says about itself, as short labels for the Designer (empty for the player's own classes). */
export function levelBadges(bp: Blueprint): { label: string; title: string }[] {
  if (bp.origin !== 'level') return [];
  const out = [{ label: 'Mission', title: 'This class belongs to the mission. It is not part of your saved designs.' }];
  const design = locksDesign(bp);
  const script = locksScript(bp);
  if (design && script) out.push({ label: 'Locked', title: 'The mission fixes both its parts and its program.' });
  else if (design) out.push({ label: 'Design locked', title: 'The mission fixes its parts. Its program may be changed.' });
  else if (script) out.push({ label: 'Program locked', title: 'The mission fixes its program. You can read it but not change it.' });
  if (bp.required) out.push({ label: 'Required', title: 'The mission needs this class: it cannot be retired.' });
  if (bp.playerMay === false) out.push({ label: 'Not buildable', title: 'The mission does not let you produce or place this class.' });
  return out;
}

/** The labels as HTML chips. */
export const badgesHtml = (bp: Blueprint): string => levelBadges(bp).map((b) => `<span class="class-badge" title="${esc(b.title)}">${esc(b.label)}</span>`).join('');
