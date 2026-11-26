import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { parseLevel, serialiseLevel } from '@wst/engine';
import { CAMPAIGNS_DIR, loadCampaigns } from '../src/campaign';
import { buildLevelRoom, setUpHuman } from '../src/levelMatch';

/**
 * Audit of every shipped campaign level (campaigns/<campaign>/maps/*.json): each must be a clean v2 document, build with
 * no problems, run its mission headless for 600 ticks without a fault, and be reachable from its campaign.json.
 */

interface Shipped {
  readonly campaign: string;
  readonly id: string;
  readonly path: string;
  readonly text: string;
}

const dirs = (path: string): string[] => readdirSync(path, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
const shipped: Shipped[] = [];
const campaignJson = new Map<string, { maps: string[] }>();
for (const campaign of dirs(CAMPAIGNS_DIR)) {
  const file = join(CAMPAIGNS_DIR, campaign, 'campaign.json');
  if (!existsSync(file)) continue;
  campaignJson.set(campaign, JSON.parse(readFileSync(file, 'utf8')));
  const maps = join(CAMPAIGNS_DIR, campaign, 'maps');
  if (!existsSync(maps)) continue;
  for (const f of readdirSync(maps).filter((n) => n.endsWith('.json')).sort()) {
    const path = join(maps, f);
    shipped.push({ campaign, id: f.slice(0, -5), path, text: readFileSync(path, 'utf8') });
  }
}

/** Every `PREFIX_NAME` constant a script uses, with the prefixes of the level's own names. */
const CONSTANT = /\b(?:R|MK|P|U|F|T|C|S|O)_[A-Z0-9_]+\b/g;
const stripComments = (s: string): string => s.replace(/\/\/[^\n]*/g, '').replace(/'[^'\n]*'/g, "''");

describe('shipped campaign levels', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  beforeAll(() => warn.mockClear());
  afterAll(() => warn.mockRestore());

  it('finds the six levels', () => {
    expect(shipped.map((s) => `${s.campaign}/${s.id}`)).toEqual([
      'storyline/01-landfall',
      'storyline/02-the-long-ridge',
      'storyline/03-the-citadel',
      'tutorial/01-first-steps',
      'tutorial/02-making-a-stand',
      'tutorial/03-the-gauntlet',
    ]);
  });

  describe.each(shipped.map((s) => [`${s.campaign}/${s.id}`, s] as const))('%s', (_name, level) => {
    const parsed = parseLevel(JSON.parse(level.text));

    it('parses with no errors or warnings', () => {
      expect(parsed.errors).toEqual([]);
      expect(parsed.warnings).toEqual([]);
      expect(parsed.doc).toBeDefined();
    });

    it('round-trips through the serialiser, and the text is stable', () => {
      const doc = parsed.doc!;
      const once = serialiseLevel(doc);
      const again = parseLevel(JSON.parse(once));
      expect(again.errors).toEqual([]);
      expect(again.warnings).toEqual([]);
      expect(again.doc).toEqual(doc);
      expect(serialiseLevel(again.doc!)).toBe(once);
      // The file on disk is already the canonical form (what the editor would write).
      expect(level.text.replace(/\r\n/g, '\n')).toBe(once);
    });

    it('builds, creates its director and runs its mission for 600 ticks without a fault', () => {
      const doc = parsed.doc!;
      const room = buildLevelRoom(doc);
      expect(room.build.problems).toEqual([]);
      expect(room.director.problems).toEqual([]);
      setUpHuman(room);
      const { sim } = room.build;
      const d = room.director;
      for (let i = 0; i < 600; i++) {
        const held = d.scenePaused;
        if (!held) sim.step();
        d.step(!held);
        sim.commit();
      }
      expect(d.faulted).toEqual([]);
      expect(d.problems).toEqual([]);
      expect(d.log.filter((e) => /fault/i.test(e.text ?? ''))).toEqual([]);
    });

    it('uses only names that exist and says only strings that exist', () => {
      const doc = parsed.doc!;
      const room = buildLevelRoom(doc);
      const names = room.director.names.constants;
      const script = stripComments(room.director.mission.script);
      const used = [...new Set(script.match(CONSTANT) ?? [])];
      expect(used.filter((c) => !names.has(c))).toEqual([]);
      for (const c of used.filter((u) => u.startsWith('S_'))) {
        const entry = Object.values(doc.strings)[names.get(c)!];
        expect(entry?.text.trim(), `${c} has text`).toBeTruthy();
      }
      for (const [key, s] of Object.entries(doc.strings)) {
        expect(s.text.trim(), `string ${key}`).not.toBe('');
        expect(s.speaker.trim(), `speaker of ${key}`).not.toBe('');
      }
      // One trigger entry per handler, every objective is used by the script.
      expect(room.director.triggers.length).toBe(room.director.mission.triggers.length);
      for (const o of room.director.mission.objectives) expect(used, `objective ${o.key} is used`).toContain(`O_${o.key.toUpperCase()}`);
    });

    it('has victory and defeat rules that resolve', () => {
      const doc = parsed.doc!;
      const objects = new Set(doc.objects.flatMap((o) => (o.type === 'unit' && o.name ? [o.name] : [])));
      const regions = new Set(doc.regions.map((r) => r.name));
      for (const rule of [doc.victory, doc.defeat]) {
        if (rule.type === 'destroy-named') for (const n of rule.names) expect(objects.has(n), `object ${n}`).toBe(true);
        if (rule.type === 'reach-region') expect(regions.has(rule.region), `region ${rule.region}`).toBe(true);
        if (rule.type === 'survive') expect(rule.seconds).toBeGreaterThan(0);
      }
      const script = parsed.doc!.triggers as { script?: string } | unknown[];
      const text = Array.isArray(script) ? '' : (script.script ?? '');
      if (doc.victory.type === 'script') expect(text).toMatch(/\bwin\(\)/);
      if (doc.defeat.type === 'script') expect(text).toMatch(/\blose\(\)/);
      // A level the mission alone ends must be loseable too, or the player is stuck.
      if (doc.victory.type === 'script' && doc.defeat.type === 'eliminate') expect(doc.factions.some((f) => f.kind === 'player')).toBe(true);
    });

    it('has a briefing with a title and an objective, and a named player and opponent', () => {
      const { briefing, name } = parsed.doc!.meta;
      expect(name.trim()).not.toBe('');
      expect(briefing.title.trim()).not.toBe('');
      expect(briefing.story.length).toBeGreaterThan(0);
      expect(briefing.objectives.length).toBeGreaterThan(0);
      expect(parsed.doc!.factions.filter((f) => f.kind === 'player')).toHaveLength(1);
    });

    it('is listed in its campaign.json', () => {
      expect(campaignJson.get(level.campaign)?.maps).toContain(level.id);
    });
  });

  it('every level a campaign.json names has a file, and every campaign file is listed once', () => {
    for (const [campaign, json] of campaignJson) {
      expect(new Set(json.maps).size, `${campaign} lists a level twice`).toBe(json.maps.length);
      for (const id of json.maps) expect(existsSync(join(CAMPAIGNS_DIR, campaign, 'maps', `${id}.json`)), `${campaign}/${id}`).toBe(true);
      const files = shipped.filter((s) => s.campaign === campaign).map((s) => s.id);
      expect([...files].sort()).toEqual([...json.maps].sort());
    }
  });

  it('loads through the server loader with sane level info and no warnings', async () => {
    warn.mockClear();
    const loaded = await loadCampaigns(CAMPAIGNS_DIR);
    expect(warn.mock.calls.map((c) => String(c[0]))).toEqual([]);
    expect(loaded.info.map((c) => c.id)).toEqual(['tutorial', 'storyline']);
    for (const campaign of loaded.info) {
      expect(campaign.name).not.toBe('');
      expect(campaign.summary).not.toBe('');
      expect(campaign.story.length).toBeGreaterThan(0);
      expect(campaign.levels.map((l) => l.id)).toEqual(campaignJson.get(campaign.id)!.maps);
      for (const info of campaign.levels) {
        const level = loaded.levels.get(`${campaign.id}/${info.id}`);
        expect(level, `${campaign.id}/${info.id} loaded`).toBeDefined();
        expect(info.name).not.toBe('');
        expect(info.width).toBe(level!.doc.terrain.width);
        expect(info.height).toBe(level!.doc.terrain.height);
        expect(info.briefing.title).not.toBe('');
        expect(info.briefing.story.length).toBeGreaterThan(0);
        expect(info.briefing.objectives.length).toBeGreaterThan(0);
        expect(level!.map.terrain.length).toBe(info.width * info.height);
      }
    }
  });
});
