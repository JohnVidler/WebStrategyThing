import { describe, expect, it } from 'vitest';
import { createLevelMatch, LEVEL_CAPS, LEVEL_FORMAT, LEVEL_VERSION, parseLevel, portraitOf, Rng, serialiseLevel, TILE, type LevelDoc } from '../src';

/** A 40 x 32 level: a lake, a rock band, a player and a scripted enemy, a named turret, a field and a site. */
export function sampleDoc(): LevelDoc {
  const width = 40;
  const height = 32;
  const rows: string[] = [];
  for (let y = 0; y < height; y++) {
    let row = '';
    for (let x = 0; x < width; x++) {
      if (x >= 18 && x <= 23 && y >= 4 && y <= 9) row += y >= 6 && y <= 7 && x >= 20 && x <= 21 ? 'c' : 'a'; // a lake, deeper in the middle
      else if (y === 16 && x >= 8 && x <= 30) row += x === 20 ? '0' : '3'; // a rock band with a gap
      else row += '0';
    }
    rows.push(row);
  }
  return {
    format: LEVEL_FORMAT,
    version: LEVEL_VERSION,
    seed: 77,
    meta: { name: 'Sample', briefing: { title: 'Sample level', story: ['Hold the line.'], objectives: ['Survive.'], tips: [] } },
    terrain: { width, height, rows },
    features: [
      { kind: 'vent', x: 4, y: 20 },
      { kind: 'hall', x: 2, y: 27 },
    ],
    factions: [
      { slot: 1, name: 'You', colour: 0x4ea1ff, kind: 'player', team: 0, matter: 500, start: { type: 'drop', x: 6, y: 6 } },
      { slot: 2, name: 'Raiders', colour: 0xff6b5b, kind: 'scripted', team: 0, matter: 200, start: { type: 'none' } },
    ],
    objects: [
      { type: 'field', x: 10, y: 10, amount: 900 },
      { type: 'unit', owner: 2, class: 'Resource Silo', x: 30, y: 6, hp: 100, energy: 100 },
      { type: 'unit', owner: 2, class: 'Laser Turret', x: 28, y: 10, hp: 50, energy: 25, name: 'Gate_Turret', showName: true },
      { type: 'unit', owner: 2, class: 'Guard', x: 26, y: 12, hp: 100, energy: 100 },
      { type: 'unit', owner: 1, class: 'Solar Array', x: 5, y: 12, hp: 100, energy: 100, site: true },
      { type: 'unit', owner: 1, class: 'Harvester', x: 8, y: 9, hp: 80, energy: 100, cargo: 10, name: 'First_Harvester' },
    ],
    regions: [{ name: 'Gate', x: 18, y: 14, w: 5, h: 4 }],
    markers: [{ name: 'Rally', x: 12, y: 12 }],
    paths: [{ name: 'Patrol', points: [{ x: 26, y: 12 }, { x: 30, y: 12 }] }],
    classes: [{ name: 'Guard', parts: ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light'], program: '', owners: [2], playerMay: false, required: false, lock: 'none' }],
    limits: { chassis: ['chassis.light'], starters: ['Harvester', 'Scout'] },
    climate: { skies: ['dry', 'rain'], spellSeconds: 120, windMax: 60 },
    fog: false,
    victory: { type: 'destroy-named', names: ['Gate_Turret'] },
    defeat: { type: 'survive', seconds: 900 },
    triggers: [{ id: 'intro', when: { event: 'Start' }, do: ['say', 'hello'] }],
    strings: { welcome: { speaker: 'Command', text: 'Welcome, commander.' } },
  };
}

describe('level documents', () => {
  it('parses a complete document without warnings and round-trips through text', () => {
    const doc = sampleDoc();
    const first = parseLevel(JSON.parse(JSON.stringify(doc)));
    expect(first.errors).toEqual([]);
    expect(first.warnings).toEqual([]);
    expect(first.doc).toEqual(doc);
    const text = serialiseLevel(doc);
    expect(text.endsWith('}\n')).toBe(true);
    const back = parseLevel(JSON.parse(text));
    expect(back.warnings).toEqual([]);
    expect(back.doc).toEqual(doc);
    expect(serialiseLevel(back.doc!)).toBe(text);
    // One terrain row per line, two-space indent, stable key order.
    const lines = text.split('\n');
    for (const row of doc.terrain.rows) expect(lines).toContain(`      "${row}"${row === doc.terrain.rows.at(-1) ? '' : ','}`);
    expect(Object.keys(JSON.parse(text))).toEqual(['format', 'version', 'seed', 'meta', 'terrain', 'features', 'factions', 'objects', 'regions', 'markers', 'paths', 'classes', 'limits', 'climate', 'fog', 'victory', 'defeat', 'triggers', 'strings']);
  });

  it('fills defaults for a minimal document', () => {
    const rows = Array.from({ length: 24 }, () => '0'.repeat(24));
    const r = parseLevel({ format: LEVEL_FORMAT, version: 2, terrain: { rows }, factions: [{ slot: 1, kind: 'player' }] });
    expect(r.errors).toEqual([]);
    const d = r.doc!;
    expect(d.terrain).toEqual({ width: 24, height: 24, rows });
    expect(d.fog).toBe(true);
    expect(d.victory).toEqual({ type: 'eliminate' });
    expect(d.factions[0]).toMatchObject({ slot: 1, name: 'Faction 1', team: 0, matter: 0, start: { type: 'none' } });
    expect(d.triggers).toEqual([]);
    expect(d.limits).toBeUndefined();
    expect(parseLevel(JSON.parse(serialiseLevel(d))).doc).toEqual(d);
  });

  it('drops bad parts with warnings and keeps the rest', () => {
    const json = JSON.parse(JSON.stringify(sampleDoc()));
    json.objects.push({ type: 'unit', owner: 9, class: 'Tank', x: 2, y: 2 }, { type: 'unit', owner: 2, class: 'Nonesuch', x: 2, y: 2 }, { type: 'unit', owner: 2, class: 'Tank', x: 400, y: 2 });
    json.objects.push({ type: 'unit', owner: 2, class: 'Tank', x: 3, y: 3, name: 'Gate_Turret' });
    json.features.push({ kind: 'castle', x: 1, y: 1 }, { kind: 'hall', x: 39, y: 31 });
    json.regions.push({ name: 'gate', x: 1, y: 1, w: 2, h: 2 }, { name: '9bad', x: 1, y: 1, w: 2, h: 2 });
    json.factions.push({ slot: 2, kind: 'bot' }, { slot: 3, kind: 'player' });
    json.victory = { type: 'reach-region', region: 'Nowhere' };
    json.classes.push({ name: 'Tank', parts: ['chassis.light'], owners: [2] }, { name: 'Odd', parts: ['not.a.part'], owners: [2] });
    const r = parseLevel(json);
    expect(r.errors).toEqual([]);
    expect(r.warnings.length).toBeGreaterThanOrEqual(9);
    expect(r.doc!.objects).toHaveLength(sampleDoc().objects.length + 1); // only the repeated-name tank survives, nameless
    expect(r.doc!.objects.at(-1)).not.toHaveProperty('name');
    expect(r.doc!.features).toHaveLength(2);
    expect(r.doc!.regions.map((x) => x.name)).toEqual(['Gate']);
    expect(r.doc!.factions.map((f) => f.slot)).toEqual([1, 2]);
    expect(r.doc!.victory).toEqual({ type: 'eliminate' });
    expect(r.doc!.classes.map((c) => c.name)).toEqual(['Guard']);
  });
});

describe('level limits', () => {
  const refused = (json: unknown): string[] => {
    const r = parseLevel(json);
    expect(r.doc).toBeUndefined();
    expect(r.errors.length).toBeGreaterThan(0);
    return r.errors;
  };

  it('refuses what cannot be played, never throwing', () => {
    for (const bad of [undefined, null, 5, 'level', [], {}, { format: 'other' }, { format: LEVEL_FORMAT, version: 3 }, { format: LEVEL_FORMAT, version: 2 }]) refused(bad);
    const good = sampleDoc();
    refused({ ...good, terrain: { ...good.terrain, rows: good.terrain.rows.slice(0, 10) } });
    refused({ ...good, terrain: { ...good.terrain, rows: good.terrain.rows.map((r, i) => (i === 3 ? r + '0' : r)) } });
    refused({ ...good, terrain: { ...good.terrain, rows: good.terrain.rows.map((r, i) => (i === 3 ? r.replace('0', 'Z') : r)) } });
    refused({ ...good, terrain: { ...good.terrain, rows: Array.from({ length: LEVEL_CAPS.maxSize + 1 }, () => '0'.repeat(30)) } });
    refused({ ...good, terrain: { ...good.terrain, rows: Array.from({ length: 30 }, () => '0'.repeat(LEVEL_CAPS.maxSize + 1)) } });
    refused({ ...good, terrain: { rows: [1, 2, 3] } });
    refused({ ...good, factions: [] });
    refused({ ...good, factions: [{ slot: 2, kind: 'bot' }] });
    refused({ ...good, factions: 'many' });
  });

  it('keeps a safe portrait reference on a string and drops anything else with a warning', () => {
    const base = JSON.parse(serialiseLevel(sampleDoc()));
    base.strings = {
      a: { speaker: 'Ana', text: 'Hi', portrait: 'ana.png' },
      b: { speaker: 'Bo', text: 'Yo' },
      c: { speaker: 'Cy', text: 'Hey', portrait: 'https://evil.example/x.png' },
      d: { speaker: 'Di', text: 'Hey', portrait: '../x.png' },
      e: { speaker: 'Ed', text: 'Hey', portrait: 'plain-id' },
      f: { speaker: 'Fy', text: 'Hey', portrait: 'data:image/png;base64,AAAA' },
    };
    const r = parseLevel(base);
    expect(r.doc!.strings.a.portrait).toBe('ana.png');
    expect(r.doc!.strings.b).toEqual({ speaker: 'Bo', text: 'Yo' });
    for (const k of 'cdef') expect(r.doc!.strings[k].portrait).toBeUndefined();
    expect(r.warnings.filter((w) => w.includes('portrait'))).toHaveLength(4);
    const again = JSON.parse(serialiseLevel(r.doc!));
    expect(again.strings.a).toEqual({ speaker: 'Ana', text: 'Hi', portrait: 'ana.png' });
    expect('portrait' in again.strings.b).toBe(false);
    expect('speakers' in again).toBe(false);
  });

  it('reads the speaker portrait table, caps it, and a line falls back to its speaker', () => {
    const base = JSON.parse(serialiseLevel(sampleDoc()));
    base.strings = { a: { speaker: 'Ana', text: 'Hi' }, b: { speaker: 'Ana', text: 'Yo', portrait: 'own.png' } };
    base.speakers = { Ana: 'ana.png', Bad: 'http://x/y.png', '': 'z.png' };
    const r = parseLevel(base);
    expect(r.doc!.speakers).toEqual({ Ana: 'ana.png' });
    expect(r.warnings.length).toBe(2);
    expect(portraitOf(r.doc!, r.doc!.strings.a)).toBe('ana.png');
    expect(portraitOf(r.doc!, r.doc!.strings.b)).toBe('own.png');
    expect(JSON.parse(serialiseLevel(r.doc!)).speakers).toEqual({ Ana: 'ana.png' });
    const many = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`N${i}`, 'p.png']));
    expect(Object.keys(parseLevel({ ...base, speakers: many }).doc!.speakers!)).toHaveLength(64);
    expect(parseLevel({ ...base, speakers: 'x' }).warnings.some((w) => w.includes('speakers'))).toBe(true);
  });

  it('trims oversized lists and strings', () => {
    const json = JSON.parse(JSON.stringify(sampleDoc()));
    json.objects = Array.from({ length: LEVEL_CAPS.objects + 500 }, (_, i) => ({ type: 'field', x: i % 40, y: (i >> 3) % 32, amount: 5 }));
    json.markers = Array.from({ length: LEVEL_CAPS.markers + 5 }, (_, i) => ({ name: `M${i}`, x: 1, y: 1 }));
    json.strings = Object.fromEntries(Array.from({ length: LEVEL_CAPS.strings + 5 }, (_, i) => [`S${i}`, { speaker: 'x'.repeat(500), text: 'y'.repeat(9000) }]));
    json.meta.briefing.story = Array.from({ length: 200 }, () => 'z'.repeat(5000));
    json.meta.name = 'n'.repeat(500);
    json.paths = [{ name: 'Long', points: Array.from({ length: 1000 }, () => ({ x: 2, y: 2 })) }];
    json.classes[0].program = 'p'.repeat(LEVEL_CAPS.programLength + 1);
    const r = parseLevel(json);
    const d = r.doc!;
    expect(d.objects).toHaveLength(LEVEL_CAPS.objects);
    expect(d.markers).toHaveLength(LEVEL_CAPS.markers);
    expect(Object.keys(d.strings)).toHaveLength(LEVEL_CAPS.strings);
    expect(d.strings.S0.speaker.length).toBe(LEVEL_CAPS.speakerLength);
    expect(d.strings.S0.text.length).toBe(LEVEL_CAPS.textLength);
    expect(d.meta.briefing.story).toHaveLength(LEVEL_CAPS.briefingLines);
    expect(d.meta.briefing.story[0].length).toBe(LEVEL_CAPS.lineLength);
    expect(d.meta.name.length).toBe(LEVEL_CAPS.levelNameLength);
    expect(d.paths[0].points).toHaveLength(LEVEL_CAPS.pathPoints);
    expect(d.classes[0].program).toBe('');
    expect(r.warnings.length).toBeGreaterThan(3);
  });

  it('caps the triggers value (size, depth, shape) and ignores a hostile __proto__ key', () => {
    const json = JSON.parse(JSON.stringify(sampleDoc()));
    json.triggers = ['x'.repeat(LEVEL_CAPS.triggerSize)];
    expect(parseLevel(json).doc!.triggers).toEqual([]);
    let deep: unknown = 'leaf';
    for (let i = 0; i < 5000; i++) deep = [deep];
    json.triggers = deep;
    const deepResult = parseLevel(json);
    expect(deepResult.doc!.triggers).toEqual([]);
    expect(deepResult.warnings.some((w) => w.includes('triggers'))).toBe(true);
    json.triggers = JSON.parse('{"a":{"__proto__":{"polluted":true},"b":[1,2,{"c":null}]}}');
    const ok = parseLevel(json).doc!;
    expect(ok.triggers).toEqual({ a: { b: [1, 2, { c: null }] } });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    json.triggers = [{ n: Number.POSITIVE_INFINITY }];
    expect(parseLevel(json).doc!.triggers).toEqual([]);
  });

  it('survives random damage: never throws, and whatever it accepts builds', () => {
    const base = JSON.parse(JSON.stringify(sampleDoc()));
    const rng = new Rng(12345);
    const junk = [null, 0, -1, 1e9, NaN, 'x', '', [], {}, true, { x: 1 }, [1, 2], 2.5, '#zzzzzz'];
    const mutate = (node: unknown, depth: number): void => {
      if (!node || typeof node !== 'object' || depth > 6) return;
      const o = node as Record<string, unknown>;
      const keys = Object.keys(o);
      if (!keys.length) return;
      const k = keys[rng.int(keys.length)];
      const roll = rng.int(10);
      if (roll < 4) o[k] = junk[rng.int(junk.length)];
      else if (roll < 5) delete o[k];
      else mutate(o[k], depth + 1);
    };
    for (let i = 0; i < 300; i++) {
      const doc = JSON.parse(JSON.stringify(base));
      for (let m = 0, n = 1 + rng.int(4); m < n; m++) mutate(doc, 0);
      const r = parseLevel(doc);
      if (!r.doc) continue;
      const built = createLevelMatch(r.doc);
      for (let t = 0; t < 3; t++) built.sim.step();
    }
  });
});

describe('building a level', () => {
  it('builds exactly what the document says and runs', () => {
    const doc = parseLevel(sampleDoc()).doc!;
    const b = createLevelMatch(doc);
    expect(b.problems).toEqual([]);
    const { sim } = b;
    expect(sim.config).toEqual({ width: 40, height: 32, seed: 77 });
    // Terrain is the rows, water and rock included, and nothing else.
    expect(sim.terrain.encode()).toBe(doc.terrain.rows.join(''));
    expect(sim.terrain.elevationAt(18, 4)).toBe(-1);
    expect(sim.terrain.elevationAt(20, 6)).toBe(-3);
    expect(sim.terrain.elevationAt(10, 16)).toBe(3);
    expect(sim.terrain.elevationAt(20, 16)).toBe(0);
    // The one field, with the amount asked for, and no wanderers or other fields.
    expect(sim.resource.dense).toHaveLength(1);
    expect(sim.resource.f.amount[sim.resource.dense[0]]).toBe(900);
    expect(sim.feature.dense).toHaveLength(2);
    // Owners: slot n is owner n by default.
    expect(b.owners.get(1)).toBe(1);
    expect(b.owners.get(2)).toBe(2);
    expect(b.pendingStarts.map((s) => s.slot)).toEqual([1]); // the player's drop is the caller's
    const turret = b.named.get('Gate_Turret')!;
    expect(sim.blueprintOf(turret)!.name).toBe('Laser Turret');
    expect(sim.unit.f.owner[turret]).toBe(2);
    expect(sim.isSite(turret)).toBe(false);
    expect(sim.health.f.hp[turret]).toBe(Math.floor(sim.stats(turret).hp / 2));
    expect(sim.energy.f.amount[turret]).toBe(Math.floor(sim.stats(turret).energyCapacity / 4));
    const harvester = b.named.get('First_Harvester')!;
    expect(sim.cargo.f.amount[harvester]).toBe(10);
    expect([sim.pos.f.x[harvester], sim.pos.f.y[harvester]]).toEqual([8 * TILE + TILE / 2, 9 * TILE + TILE / 2]);
    const sites = sim.unit.dense.filter((e) => sim.isSite(e));
    expect(sites).toHaveLength(1);
    expect(sim.blueprintOf(sites[0])!.name).toBe('Solar Array');
    expect(sim.blueprints.find(2, 'Guard')!.owner).toBe(2);
    expect(sim.blueprints.find(1, 'Guard')).toBeUndefined();
    expect(sim.weather.climate).toMatchObject({ spellTicks: 1200, windMax: 60 });
    expect(sim.requirePlacementVision).toBe(false);
    // The silo is the enemy's only one, so all its starting matter went there.
    const silo = sim.stockpile.dense.find((e) => sim.unit.f.owner[e] === 2)!;
    expect(sim.stockpile.f.amount[silo]).toBe(200);
    for (let i = 0; i < 100; i++) sim.step();
    expect(sim.tick).toBe(100);
  });

  it('is deterministic and draws no random numbers', () => {
    const doc = parseLevel(sampleDoc()).doc!;
    const snapshot = (b: ReturnType<typeof createLevelMatch>) => ({
      terrain: b.sim.terrain.encode(),
      entities: [...b.sim.unit.dense, ...b.sim.resource.dense, ...b.sim.feature.dense].map((e) => [e, b.sim.pos.f.x[e], b.sim.pos.f.y[e], b.sim.unit.has(e) ? b.sim.unit.f.owner[e] : -1, b.sim.unit.has(e) ? b.sim.blueprintOf(e)!.name : '']),
      blueprints: b.sim.blueprints.all().map((bp) => [bp.id, bp.owner, bp.name, bp.parts.join()]),
    });
    const a = createLevelMatch(doc);
    const c = createLevelMatch(doc);
    expect(snapshot(a)).toEqual(snapshot(c));
    expect(a.sim.rng.nextU32()).toBe(new Rng(77).nextU32());
    // Running both the same number of ticks keeps them identical.
    for (let i = 0; i < 50; i++) {
      a.sim.step();
      c.sim.step();
    }
    expect(snapshot(a)).toEqual(snapshot(c));
  });

  it('maps faction slots to the owner ids it is given', () => {
    const doc = parseLevel(sampleDoc()).doc!;
    const b = createLevelMatch(doc, { owners: new Map([[1, 5], [2, 3]]) });
    expect(b.owners.get(1)).toBe(5);
    expect(b.sim.unit.f.owner[b.named.get('Gate_Turret')!]).toBe(3);
    expect(b.sim.unit.f.owner[b.named.get('First_Harvester')!]).toBe(5);
    expect(() => createLevelMatch(doc, { owners: { 1: 3, 2: 3 } })).toThrow();
  });

  it('places the starter base of a computer faction and reports what does not fit', () => {
    const json = JSON.parse(JSON.stringify(sampleDoc()));
    json.factions[1] = { slot: 2, name: 'Bot', kind: 'bot', matter: 300, start: { type: 'base', x: 40, y: 40 }, bot: { skill: 3, pace: 2 } };
    json.objects = json.objects.filter((o: { owner?: number }) => o.owner !== 2);
    json.classes = [];
    json.terrain.width = 64;
    json.terrain.height = 64;
    json.terrain.rows = Array.from({ length: 64 }, (_, y) => (y === 16 ? '0'.repeat(10) + '3' + '0'.repeat(53) : '0'.repeat(64)));
    json.victory = { type: 'eliminate' };
    json.defeat = { type: 'eliminate' };
    json.objects.push({ type: 'unit', owner: 1, class: 'Laser Turret', x: 20, y: 16, hp: 100, energy: 100 }); // open ground: fine
    json.objects.push({ type: 'unit', owner: 1, class: 'Laser Turret', x: 10, y: 16, hp: 100, energy: 100 }); // on a rock tile
    json.features.push({ kind: 'hall', x: 10, y: 16 });
    const r = parseLevel(json);
    expect(r.errors).toEqual([]);
    expect(r.doc!.factions[1].bot).toEqual({ skill: 3, pace: 2 });
    const b = createLevelMatch(r.doc!);
    const hq = b.sim.unit.dense.find((e) => b.sim.unit.f.owner[e] === 2 && b.sim.blueprintOf(e)!.name === 'HQ');
    expect(hq).toBeDefined();
    expect(b.problems).toHaveLength(2);
    expect(b.problems.some((p) => p.includes('Laser Turret') && p.includes('10,16'))).toBe(true);
    expect(b.problems.some((p) => p.includes('hall'))).toBe(true);
    expect(b.sim.rng.nextU32()).toBe(new Rng(77).nextU32());
    for (let i = 0; i < 100; i++) b.sim.step();
  });
});
