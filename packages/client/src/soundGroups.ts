/**
 * Which sounds each page needs. An entry is a tag or the start of one: `ui` covers `ui.click` and every other `ui.` tag.
 * A mission's recorded lines (`story.`) are in no group: its Start dialog and each line ask for their own (`SoundPlayer.prepare`).
 * A sound left out of every group still loads the first time it is asked for, but that first play is silent.
 */

/** The menus: their own sounds, the radio chatter, and the two clips the Options volume sliders play. */
export const MENU_SOUNDS: readonly string[] = ['ui', 'menu', 'music', 'chatter', 'ambient.menu', 'voice.marine.select', 'alert.power_restored'];

/**
 * Everything a match plays, all fetched and decoded before it is joined, so nothing loads during play. The menu downloads
 * the same list quietly, in this order. The drop-in plays chatter; `voice` is every unit voice (squads, drones, machines).
 */
export const MATCH_SOUNDS: readonly string[] = [
  'ui', 'menu', 'music', 'chatter', 'lobby', 'match', 'select', 'order', 'build', 'produce', 'module', 'action', 'camera',
  'combat', 'death', 'unit', 'building', 'alert', 'ambient', 'sting', 'mission', 'voice',
];
