// Shared by every mission of the new tutorial (TUTORIAL_CAMPAIGN.md). A mission file (m1.mjs, m2.mjs, ...) default-exports
// `mission({...})`; `npx tsx scripts/build-tutorial.mjs` turns each into campaigns/training/maps/<id>.json. The lines live
// here and nowhere else: the level, the recordings (tools/voice/tutorial.py) and the tests all read them from the mission file.
import { writeMissionScript } from '../../packages/engine/src/index.ts';

/** The cast: who may speak, and the name on screen. Voices and delivery settings are in tools/voice/tutorial.yaml. */
export const CAST = { marlow: 'Sergeant Marlow', control: 'Control', pip: 'Pip', tully: 'Tully', grist: 'Grist', seven: 'Seven' };

export const YOU = 1;
export const DRONES = 2;

/** A spoken line: character, delivery hint, the words, and optional on-screen help that is never spoken (`[key orderAttack]` is the player's own key). */
export const say = (who, delivery, text, help) => {
  if (!CAST[who]) throw new Error(`no character "${who}"`);
  return { who, delivery, speaker: CAST[who], text, ...(help && { help }) };
};
/** The game talking (hints, prompts, buttons): text only, no speaker and no voice. */
export const label = (text) => ({ speaker: '', text });

/** Terrain rows from a function of the tile: '0' open ground, '1' to '9' rock height, 'a' to 'i' water, lava and voids. */
export const terrain = (width, height, at) => ({
  width,
  height,
  rows: Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => at(x, y)).join('')),
});
/** A steady pseudo-random number 0 to 1 for a tile, for ragged edges. */
export const rough = (x, y, seed = 1) => {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** A placed unit or building. `extra` takes `energy`, `hp` and so on. */
export const unit = (owner, cls, x, y, name, extra = {}) => ({ type: 'unit', owner, class: cls, x, y, hp: 100, energy: 100, ...(name && { name }), ...extra });
/** One of the cast: players see the name under it. */
export const hero = (owner, cls, x, y, name, extra = {}) => unit(owner, cls, x, y, name, { showName: true, ...extra });
export const field = (x, y, amount) => ({ type: 'field', x, y, amount });

/** The number in a mission's recordings and tags: `story.tutorial.m1.welcome`. */
export const voiceTag = (n, key) => `story.tutorial.m${n}.${key}`;

/**
 * A mission. `script` is the flow text; it needs no trigger list (one plain entry per `on(...)` is made, as every handler
 * checks the state for itself). `objectives` is `{ key: text }`, all hidden at first.
 */
export function mission(m) {
  const handlers = (m.script.match(/^on\((\w+)/gm) ?? []).map((h, i) => ({ name: `${h.slice(3).toLowerCase()}_${i + 1}`, enabled: true, once: false }));
  const doc = (voices = {}) => ({
    format: 'wst-level',
    version: 2,
    seed: 700 + m.n,
    meta: { name: m.name, ...(m.description && { description: m.description }), briefing: m.briefing },
    terrain: m.terrain,
    features: m.features ?? [],
    factions: [
      { slot: YOU, name: 'You', colour: 0x4ea1ff, kind: 'player', team: 0, matter: m.matter ?? 0, start: m.start ?? { type: 'none' } },
      ...(m.enemy ?? [{ slot: DRONES, name: 'Training Drones', colour: 0xff6b5b, kind: 'scripted', team: 0, matter: 0, start: { type: 'none' } }]),
    ],
    objects: m.objects,
    regions: m.regions ?? [],
    markers: m.markers ?? [],
    paths: m.paths ?? [],
    classes: m.classes ?? [],
    // No player designs in the tutorial: only the listed starter classes.
    limits: { chassis: [], modules: [], designs: 0, starters: m.starters },
    climate: m.climate ?? { skies: ['dry'], dayCycle: false, startTime: 40, windMin: 40, windMax: 60 },
    fog: true,
    victory: { type: 'script' },
    defeat: m.defeat ?? { type: 'script' },
    triggers: writeMissionScript({ script: m.script, triggers: handlers, objectives: Object.entries(m.objectives).map(([key, text]) => ({ key, text, state: 'hidden' })) }),
    strings: Object.fromEntries(
      Object.entries(m.lines).map(([key, l]) => {
        const v = l.who && voices[voiceTag(m.n, key)];
        // A recording of older words is left out: silence is better than the wrong line.
        return [key, { speaker: l.speaker, text: l.text, ...(l.help && { help: l.help }), ...(v && v.text === l.text && v.who === l.who && { voice: { tag: voiceTag(m.n, key), ms: v.ms } }) }];
      }),
    ),
  });
  return { ...m, doc };
}
