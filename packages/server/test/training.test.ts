import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { parseLevel, serialiseLevel } from '@wst/engine';
import { loadCampaigns } from '../src/campaign';
import { playTraining, trainingFile, trainingFiles, trainingLevels } from './trainingHarness';

/** Rules every mission of the new tutorial keeps (TUTORIAL_CAMPAIGN.md sections 2, 3 and 8), checked on the built files. */
const PEOPLE = ['Sergeant Marlow', 'Control', 'Pip', 'Tully', 'Grist'];
const CAST = [...PEOPLE, 'Seven'];
const LONG_FORMS = /\b(is not|do not|does not|did not|cannot|can not|will not|I am|I will|(that|it|there|what) is|(we|you|they) (are|will))\b/i;

describe('the new tutorial', () => {
  it('lists every level file, in order', () => {
    expect(trainingLevels()).toEqual(trainingFiles());
  });

  it('is the tutorial players see, with the old one kept in the archive, and can be skipped through up to the last mission', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { info, archived, levels } = await loadCampaigns();
    expect(info[0].id).toBe('training');
    expect(archived.map((c) => c.id)).toEqual(['tutorial']);
    expect(info[0].skippable).toBe(true);
    for (const l of info[0].levels.slice(0, -1)) expect(l.skip, l.id).toMatch(/^This one teaches .+\.$/);
    expect(info[0].levels.at(-1)!.skip).toBeUndefined();
    for (const id of trainingLevels()) expect(levels.has(`training/${id}`)).toBe(true);
  });

  for (const id of trainingFiles()) {
    describe(id, () => {
      const parsed = parseLevel(trainingFile(id));
      const doc = parsed.doc!;
      const lines = Object.entries(doc.strings).filter(([, s]) => s.speaker);

      it('loads clean, with a script that compiles and one trigger for each handler', () => {
        expect([...parsed.errors, ...parsed.warnings]).toEqual([]);
        expect(readFileSync(new URL(`../../../campaigns/training/maps/${id}.json`, import.meta.url), 'utf8')).toBe(serialiseLevel(doc));
        const { room, d } = playTraining(id);
        expect(room.build.problems).toEqual([]);
        expect(d.problems).toEqual([]);
      });

      it('gives every line to the cast, in their own way of speaking', () => {
        for (const [key, s] of lines) {
          expect(CAST, key).toContain(s.speaker);
          expect(s.text.split(/\s+/).length, `${key} is too long`).toBeLessThanOrEqual(20);
          expect(s.text, `${key} names a key, a button or a number`).not.toMatch(/\b(click|ctrl|shift|key)\b|\d/i);
          if (s.speaker === 'Seven') expect(s.text, `${key}: machines use no contractions`).not.toMatch(/['’]/);
          else expect(s.text, `${key}: people use contractions`).not.toMatch(LONG_FORMS);
          if (s.speaker === 'Sergeant Marlow') expect(s.text, key).not.toMatch(/\b(just|simply)\b/i);
        }
      });

      it('uses every string, and every string it uses exists', () => {
        const script = (doc.triggers as { script: string }).script;
        const used = new Set([...script.matchAll(/\bS_([A-Z0-9_]+)/g)].map((m) => m[1].toLowerCase()));
        expect([...used].sort()).toEqual(Object.keys(doc.strings).map((k) => k.toLowerCase()).sort());
      });

      it('has a recording of every spoken line, in the words on screen', () => {
        const voices = JSON.parse(readFileSync(new URL('../../../scripts/tutorial/voices.json', import.meta.url), 'utf8')) as Record<string, { ms: number; text: string }>;
        const manifest = JSON.parse(readFileSync(new URL('../../../assets/core/sound/sound_manifest.json', import.meta.url), 'utf8')) as { filename?: string; tags?: string[] }[];
        for (const [key, s] of lines) {
          expect(s.voice, `${key} has no recording: run npm run voice:tutorial`).toBeDefined();
          expect(voices[s.voice!.tag].text, key).toBe(s.text);
          const clip = manifest.find((e) => e.tags?.includes(s.voice!.tag));
          expect(clip?.filename && existsSync(new URL(`../../../assets/core/${clip.filename}`, import.meta.url)), `${key}: no clip`).toBe(true);
        }
      });

      it('does nothing for a player who does nothing: no objective is completed and the mission is not won', () => {
        const t = playTraining(id);
        t.run(3000);
        expect(t.d.outcome).not.toBe('won');
        expect(t.states()).not.toMatch(/:done/);
      });

      it('plays the same way twice', () => {
        const world = () => {
          const t = playTraining(id);
          t.run(600);
          return JSON.stringify([t.spoken, t.states(), t.sim.unit.dense.map((e) => t.tileOf(e))]);
        };
        expect(world()).toBe(world());
      });
    });
  }
});
