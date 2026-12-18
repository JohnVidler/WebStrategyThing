import type { LevelDoc } from '@wst/engine';
import { newLevel } from './doc';
import { addString, setSpeakerPortrait } from './strings';
import { addFaction, addMarker, addRegion, editFaction } from './objects';
import { addObjective, setObjective, setScript } from './missionScript';
import { setAllowed, setLimited } from './levelRules';

/**
 * Dev only: a level with every kind of thing the editor panels show, for looking at the rail, Level settings, Factions, Regions,
 * Triggers and Strings tabs without building one. Pure (tested in `test/dev-gallery.test.ts`); the Dev strip's "Load sample level
 * with everything" button loads it. It has: three factions with their own colours, two regions, three markers, a speaker table, strings
 * (a typed speaker with no portrait, one with a portrait name, a long one, a briefing-annotated one), objectives in each state, part
 * limits and a count cap, and triggers that use comms, hints, a choice, points of interest, highlights, an arrow-free cue set and music.
 */

export const EVERYTHING_SCRIPT = `// Dev sample: one trigger of each kind of presentation.
on(Start, () => {
  objective(O_HOLD, SHOWN);
  objective(O_REACH, SHOWN);
  objective(O_BONUS, SHOWN);
  objective(O_SPARE, HIDDEN);
  comms(S_BRIEFING, BOTTOM);
  comms(S_MARA, MODAL);
  hint(S_HINT);
  poi(MK_RALLY);
  highlight(R_GATE);
  music(S_TRACK);
  sound(SND_PING);
  effect(FX_SPARKS, MK_BEACON, 3);
});

on(Entered, { region: R_GATE, faction: F_YOU }, () => {
  objective(O_REACH, DONE);
  comms(S_LONG, BOTTOM);
  ask(S_QUESTION, S_LEFT, S_RIGHT);
});

on(PlayerChoice, { choice: 1 }, () => {
  objective(O_BONUS, DONE);
  sound(SND_ALARM);
});

on(Every, { ticks: 600 }, () => {
  hint(S_HINT);
});
`;

/** A 64 by 48 level with everything (see the file comment). */
export function everythingLevel(): LevelDoc {
  let doc = newLevel(64, 48, 'Dev sample: everything');
  // Factions: the player plus a rival and a scripted faction, each in its own colour.
  doc = addFaction(doc, 'bot');
  doc = addFaction(doc, 'scripted');
  const colours = [0xff00aa, 0x00e5c8, 0xffd000];
  doc.factions.forEach((f, i) => {
    doc = editFaction(doc, f.slot, { colour: colours[i % colours.length] }).doc;
  });
  // Regions and markers.
  doc = addRegion(doc, 28, 20, 35, 27, 'Gate');
  doc = addRegion(doc, 4, 30, 14, 40, 'Camp');
  doc = addMarker(doc, 12, 12, 'Rally');
  doc = addMarker(doc, 40, 10, 'Beacon');
  doc = addMarker(doc, 50, 38, 'Exit');
  // Strings with a speaker table: a typed speaker with no portrait (CRT static), one with a portrait name, a long text and an annotated one.
  doc = setSpeakerPortrait(doc, 'Mara', 'mara.png');
  doc = addString(doc, 'briefing', 'Command', 'Commander, this is Command. [wait 1s]Hold the ridge. [play mission.ping]Out.');
  doc = addString(doc, 'mara', 'Mara', 'Mara here. I have your back.');
  doc = addString(doc, 'long', 'Command', Array.from({ length: 5 }, (_, i) => `Part ${i + 1}: the relay is down and the east wall is thin.`).join(' '));
  doc = addString(doc, 'hint', '', 'Try building a harvester first.');
  doc = addString(doc, 'question', '', 'Which way?');
  doc = addString(doc, 'left', '', 'Left');
  doc = addString(doc, 'right', '', 'Right');
  doc = addString(doc, 'track', '', 'sample-track');
  // Objectives: one of each starting state.
  const objectives: { key: string; text: string; state: 'shown' | 'hidden' }[] = [
    { key: 'hold', text: 'Keep your headquarters standing', state: 'hidden' },
    { key: 'reach', text: 'Reach the gate', state: 'hidden' },
    { key: 'bonus', text: 'Optional: pick a way', state: 'hidden' },
    { key: 'spare', text: 'Never shown', state: 'hidden' },
  ];
  objectives.forEach((o, i) => {
    doc = addObjective(doc);
    doc = setObjective(doc, i, { key: o.key, text: o.text, state: o.state }).doc;
  });
  // Part limits and a count cap, so the limits pane and the Designer have something to show.
  doc = setLimited(doc, 'chassis', true);
  doc = setLimited(doc, 'modules', true);
  const chassis = doc.limits?.chassis ?? [];
  const modules = doc.limits?.modules ?? [];
  if (chassis.length > 2) for (const id of chassis.slice(2)) doc = setAllowed(doc, 'chassis', id, false);
  if (modules.length > 6) for (const id of modules.slice(6)) doc = setAllowed(doc, 'modules', id, false);
  if (modules[1]) doc = { ...doc, limits: { ...doc.limits, counts: { [modules[1]]: 1 }, designs: 3 } };
  return setScript(doc, EVERYTHING_SCRIPT);
}
