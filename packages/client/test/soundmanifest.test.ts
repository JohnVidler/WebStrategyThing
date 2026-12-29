import { VOICE_LINE_TAGS, VOICE_SPEAKER_NAMES, WEAPON_KIND_CODES } from '@wst/engine';
import { describe, expect, it } from 'vitest';
import indexHtml from '../index.html?raw';
import { SoundBank, type SoundFileInfo } from '../src/soundbank';

// The core manifest holds the tag entries; the licensed one (assets/licensed/sound) holds the rest of the sounds.
const manifestFiles = import.meta.glob('../../../assets/*/sound/sound_manifest.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const manifest = Object.values(manifestFiles).flatMap((text) => JSON.parse(text) as Record<string, unknown>[]);
// A tag is listed by its own entry or by a sound that carries it.
const listed = new Set([
  ...manifest.filter((e) => typeof e.tag === 'string').map((e) => e.tag as string),
  ...manifest.flatMap((e) => (Array.isArray(e.tags) ? (e.tags as string[]) : [])),
]);
// The core clips on disk, by their path in the sound folder (names only: the files are not loaded).
const filesOnDisk = new Set(Object.keys(import.meta.glob('../../../assets/core/sound/**/*.mp3', { query: '?url', eager: false })).map((p) => p.split('/core/sound/')[1]));
/** A manifest's `filename` as the server's id for it: the path inside the sound folder. */
const idOf = (filename: unknown) => String(filename).replace(/^sound\//, '');
const sources = import.meta.glob('../src/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** Every tag the client code asks for: literal playSound() calls, data-sound attributes and the ones built in code. */
function usedTags(): Set<string> {
  const used = new Set<string>();
  for (const source of [...Object.values(sources), indexHtml]) {
    for (const m of source.matchAll(/(?:playSound|setAmbient)\((?:'bed', |'combat', |'weather', )?(?:[^'`)?:]*\? )?'([a-z0-9_]+\.[a-z0-9_.]+)'/g)) used.add(m[1]);
    for (const m of source.matchAll(/'([a-z]+\.[a-z0-9_.]+)'/g)) if (/^(ui|menu|lobby|match|select|order|build|produce|module|action|camera|combat|death|unit|building|alert|ambient|sting|music|mission)\./.test(m[1])) used.add(m[1]);
    for (const m of source.matchAll(/data-sound="([a-z0-9_.]+)"/g)) used.add(m[1]);
    for (const m of source.matchAll(/dataset\.sound = '([a-z0-9_.]+)'/g)) used.add(m[1]);
  }
  used.delete('none');
  used.delete('select.team'); // a CSS selector (select element with class team), not a sound tag
  used.delete('module'); // stands for module.on / module.off
  // The client plays combat.shot.<kind> for every weapon kind but the tesla coil (it has combat.tesla).
  for (const kind of Object.keys(WEAPON_KIND_CODES)) if (kind !== 'tesla') used.add(`combat.shot.${kind}`);
  return used;
}

describe.skipIf(!manifest.length)('shipped sound manifest', () => {
  it('lists every event as a tag entry, once', () => {
    const tags = manifest.filter((e) => typeof e.tag === 'string').map((e) => e.tag);
    expect(tags.length).toBeGreaterThan(100);
    expect(new Set(tags).size).toBe(tags.length);
  });

  it('has no reference cycles or unknown references', () => {
    const sounds = manifest
      .filter((e) => typeof e.filename === 'string')
      .map((e) => ({ file: e.filename, tags: e.tags, volume: 1, pitchVariance: 0, loop: false }) as unknown as SoundFileInfo);
    const bank = new SoundBank({
      sounds,
      tags: manifest.filter((e) => typeof e.tag === 'string').map((e) => ({ cooldownMs: 0, maxVoices: 0, only: false, ...e }) as never),
    });
    expect(bank.warnings).toEqual([]);
  });

  // The voice clips (tools/voice, installed with `npm run voice:install`) are generated sounds in assets/core/sound.
  const voiceSpeakers = [...new Set(VOICE_SPEAKER_NAMES)];
  const voiceLines = VOICE_LINE_TAGS.filter(Boolean).map((t) => t.slice('voice.'.length));
  const voiceFiles = manifest.filter((e) => typeof e.filename === 'string' && /^sound\/voice\//.test(e.filename as string));

  it('has an entry for every speaker and unit voice line (voice.<speaker>.<line>), never positional', () => {
    expect(voiceLines.length).toBeGreaterThan(10);
    const entries = new Map(manifest.filter((e) => typeof e.tag === 'string').map((e) => [e.tag as string, e]));
    const missing: string[] = [];
    for (const speaker of voiceSpeakers) {
      for (const line of voiceLines) {
        const e = entries.get(`voice.${speaker}.${line}`);
        if (!e) missing.push(`voice.${speaker}.${line}`);
        else expect(e.positional, `voice.${speaker}.${line}`).toBe(false);
      }
    }
    expect(missing).toEqual([]);
  });

  it('never leaves a speaker silent where the default speaker has a line', () => {
    const own = new Set(voiceFiles.flatMap((e) => e.tags as string[]));
    const entries = new Map(manifest.filter((e) => typeof e.tag === 'string').map((e) => [e.tag as string, e]));
    for (const speaker of voiceSpeakers.slice(1)) {
      for (const line of voiceLines) {
        const tag = `voice.${speaker}.${line}`;
        const base = `voice.${voiceSpeakers[0]}.${line}`;
        if (own.has(tag) || !own.has(base)) continue;
        expect((entries.get(tag)?.use as string[] | undefined) ?? [], tag).toContain(base);
      }
    }
  });

  it('has voice clips that are complete entries whose files exist', () => {
    expect(voiceFiles.length).toBeGreaterThan(100);
    for (const e of voiceFiles) {
      for (const field of ['name', 'author', 'license', 'url'] as const) expect(typeof e[field] === 'string' && e[field] !== '', `${e.filename} ${field}`).toBe(true);
      expect(Array.isArray(e.tags) && (e.tags as unknown[]).length > 0, `${e.filename} tags`).toBe(true);
      expect(e.volume, `${e.filename} volume`).toBeDefined();
      expect(typeof e.pitchVariance, `${e.filename} pitchVariance`).toBe('number');
      expect(filesOnDisk.has(idOf(e.filename)), String(e.filename)).toBe(true);
    }
  });

  it('lists every clip in the core sound folder', () => {
    const named = new Set(manifest.filter((e) => typeof e.filename === 'string').map((e) => idOf(e.filename)));
    expect(filesOnDisk.size).toBeGreaterThan(100);
    expect([...filesOnDisk].filter((f) => !named.has(f))).toEqual([]);
  });

  it('plays a sound for most voice tags (the bank resolves them, with no warnings)', () => {
    const sounds = manifest
      .filter((e) => typeof e.filename === 'string')
      .map((e) => ({ file: idOf(e.filename), tags: e.tags, volume: 1, pitchVariance: 0, loop: false }) as unknown as SoundFileInfo);
    const bank = new SoundBank({
      sounds,
      tags: manifest.filter((e) => typeof e.tag === 'string').map((e) => ({ cooldownMs: 0, maxVoices: 0, only: false, ...e }) as never),
    });
    expect(bank.warnings).toEqual([]);
    const silent = voiceSpeakers.flatMap((s) => voiceLines.map((l) => `voice.${s}.${l}`)).filter((t) => !bank.pool(t).sounds.length);
    // A line nobody has a clip for stays silent (the generator's pool decides which); never more than a few.
    expect(silent.length).toBeLessThan(10);
  });

  it('limits how often every sound in the world can play', () => {
    const sounds = manifest
      .filter((e) => typeof e.filename === 'string')
      .map((e) => ({ file: idOf(e.filename), tags: e.tags, volume: 1, pitchVariance: 0, loop: false }) as unknown as SoundFileInfo);
    const bank = new SoundBank({
      sounds,
      tags: manifest.filter((e) => typeof e.tag === 'string').map((e) => ({ cooldownMs: 0, maxVoices: 0, only: false, ...e }) as never),
    });
    // Engine loops are one bed per kind, so they are left out.
    const world = [...new Set([...listed, ...usedTags()])].filter((t) => /^(combat|death|unit|building)\./.test(t) && !t.startsWith('unit.move_loop'));
    expect(world.length).toBeGreaterThan(40);
    const unlimited = world.filter((t) => {
      const pool = bank.pool(t);
      return !(pool.cooldownMs > 0 || pool.maxVoices > 0);
    });
    expect(unlimited).toEqual([]);
  });

  it('has an entry for every tag the client plays', () => {
    const missing = [...usedTags()].filter((t) => !listed.has(t));
    expect(missing).toEqual([]);
  });
});
