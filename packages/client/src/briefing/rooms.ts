/** Which room a campaign's briefings are held in. Kept apart from the rooms themselves, which are only loaded when one opens. */
import { LAYOUTS, type LayoutName } from './layouts';

/** A campaign that is not here keeps the plain briefing screen. */
const CAMPAIGN_ROOMS: Readonly<Record<string, LayoutName>> = { training: 'bay' };

/** Dev builds only: a view picked on the briefing, used for every campaign until it is set back. */
const DEV_KEY = 'wst-dev-briefing-room';
/** A layout, `plain` for the old screen, or '' for what players get. */
export type RoomChoice = LayoutName | 'plain' | '';

export const isRoomChoice = (v: string): v is RoomChoice => v === '' || v === 'plain' || Object.hasOwn(LAYOUTS, v);

/** The room for a campaign's briefings, or undefined for the plain screen. */
export function roomFor(campaign: string, choice: RoomChoice = ''): LayoutName | undefined {
  if (choice === 'plain') return undefined;
  return choice || (Object.hasOwn(CAMPAIGN_ROOMS, campaign) ? CAMPAIGN_ROOMS[campaign] : undefined);
}

export function devRoomChoice(): RoomChoice {
  const held = localStorage.getItem(DEV_KEY) ?? '';
  return isRoomChoice(held) ? held : '';
}
export function setDevRoomChoice(choice: RoomChoice): void {
  if (choice) localStorage.setItem(DEV_KEY, choice);
  else localStorage.removeItem(DEV_KEY);
}
