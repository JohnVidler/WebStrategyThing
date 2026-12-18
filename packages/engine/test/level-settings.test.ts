import { describe, expect, it } from 'vitest';
import { climateOf, createLevelMatch, DAY_LENGTH, daylight, LEVEL_FORMAT, LEVEL_VERSION, MAX_UNITS_PER_PLAYER, parseLevel, Rng, serialiseLevel, Sky, Weather, type LevelClimate, type LevelDoc } from '../src';

/** A small level: an open 32 by 32 field, a player and a scripted enemy with a named turret. */
function sampleDoc(): LevelDoc {
  return {
    format: LEVEL_FORMAT,
    version: LEVEL_VERSION,
    seed: 77,
    meta: { name: 'Settings', briefing: { title: 'Settings', story: ['Go.'], objectives: [], tips: [] } },
    terrain: { width: 32, height: 32, rows: Array.from({ length: 32 }, () => '0'.repeat(32)) },
    features: [],
    factions: [
      { slot: 1, name: 'You', colour: 0x4ea1ff, kind: 'player', team: 0, matter: 100, start: { type: 'drop', x: 5, y: 5 } },
      { slot: 2, name: 'Raiders', colour: 0xff6b5b, kind: 'scripted', team: 0, matter: 0, start: { type: 'none' } },
    ],
    objects: [{ type: 'unit', owner: 2, class: 'Laser Turret', x: 24, y: 24, hp: 100, energy: 100, name: 'Gate_Turret' }],
    regions: [],
    markers: [],
    paths: [],
    classes: [],
    fog: true,
    victory: { type: 'eliminate' },
    defeat: { type: 'eliminate' },
    triggers: [],
    strings: {},
  };
}

/** The sample level with these settings (the weather ranges and everything new in M3e). */
function withSettings(climate: LevelClimate | undefined, extra: Partial<LevelDoc> = {}): LevelDoc {
  return { ...sampleDoc(), climate, ...extra };
}

describe('level settings: the file', () => {
  it('writes and reads the new climate fields and the unit cap, and round-trips them', () => {
    const doc = withSettings({ skies: ['dry', 'dry', 'mist'], startTime: 84, dayCycle: false, startSky: 'storm', lightMin: 15, lightMax: 70, windMin: 10, windMax: 40 }, { unitCap: 12 });
    const text = serialiseLevel(doc);
    const back = parseLevel(JSON.parse(text));
    expect(back.warnings).toEqual([]);
    expect(back.doc).toEqual(doc);
    expect(serialiseLevel(back.doc!)).toBe(text);
    const json = JSON.parse(text) as { climate: Record<string, unknown>; unitCap: number };
    expect(Object.keys(json.climate)).toEqual(['skies', 'windMin', 'windMax', 'startTime', 'dayCycle', 'startSky', 'lightMin', 'lightMax']);
    expect(json.unitCap).toBe(12);
  });

  it('leaves the new fields out when they are the defaults', () => {
    const r = parseLevel(JSON.parse(serialiseLevel(withSettings({ startTime: 0, dayCycle: true } as LevelClimate, { unitCap: MAX_UNITS_PER_PLAYER }))));
    expect(r.doc!.climate).toEqual({ startTime: 0 });
    expect(r.doc!.unitCap).toBeUndefined();
  });

  it('caps and repairs bad values with warnings, never throwing', () => {
    const json = JSON.parse(serialiseLevel(sampleDoc())) as Record<string, unknown>;
    json.climate = { startTime: 9999, dayCycle: 'yes', startSky: 'hail', lightMin: 80, lightMax: 20 };
    json.unitCap = 100000;
    const r = parseLevel(json);
    expect(r.errors).toEqual([]);
    expect(r.doc!.climate).toEqual({ startTime: DAY_LENGTH / 10 - 1, lightMin: 20, lightMax: 80 });
    expect(r.doc!.unitCap).toBeUndefined();
    expect(r.warnings.some((w) => w.includes('dayCycle'))).toBe(true);
    expect(r.warnings.some((w) => w.includes('startSky'))).toBe(true);
    expect(r.warnings.some((w) => w.includes('unitCap'))).toBe(true);
    json.unitCap = 0;
    expect(parseLevel(json).doc!.unitCap).toBe(1);
    json.unitCap = 'many';
    expect(parseLevel(json).doc!.unitCap).toBeUndefined();
  });
});

describe('level settings: the game obeys them', () => {
  it('holds the daylight, wind and solar to their ranges over a full day', () => {
    const doc = withSettings({ skies: ['dry', 'rain', 'storm', 'heat'], spellSeconds: 20, lightMin: 25, lightMax: 60, windMin: 30, windMax: 55, solarMin: 5, solarMax: 40 });
    const { sim } = createLevelMatch(doc);
    let sawLow = Infinity;
    let sawHigh = -Infinity;
    for (let t = 0; t <= DAY_LENGTH + 50; t++) {
      const sun = sim.sunNow();
      expect(sun).toBeGreaterThanOrEqual(25);
      expect(sun).toBeLessThanOrEqual(60);
      expect(sim.windNow()).toBeGreaterThanOrEqual(30);
      expect(sim.windNow()).toBeLessThanOrEqual(55);
      expect(sim.solarNow()).toBeGreaterThanOrEqual(5);
      expect(sim.solarNow()).toBeLessThanOrEqual(40);
      sawLow = Math.min(sawLow, sun);
      sawHigh = Math.max(sawHigh, sun);
      sim.step();
    }
    // The whole range is used: it dims to the minimum at night and reaches the maximum at midday.
    expect(sawLow).toBe(25);
    expect(sawHigh).toBe(60);
  });

  it('starts at the chosen time of day, and the clock runs on or stands still', () => {
    const running = createLevelMatch(withSettings({ startTime: 42 })).sim;
    expect(running.sunNow()).toBe(100); // midday
    for (let i = 0; i < 600; i++) running.step();
    expect(running.sunNow()).toBe(daylight(420 + 600)); // the day moved on (dusk)
    const night = createLevelMatch(withSettings({ startTime: 100, dayCycle: false })).sim;
    expect(night.sunNow()).toBe(0);
    for (let i = 0; i < DAY_LENGTH * 2; i++) {
      night.step();
      expect(night.sunNow()).toBe(0);
    }
    const noon = createLevelMatch(withSettings({ startTime: 42, dayCycle: false, lightMax: 80 })).sim;
    for (let i = 0; i < 700; i++) noon.step();
    expect(noon.sunNow()).toBe(80);
    expect(noon.lightAt(0, 0)).toBeGreaterThan(night.lightAt(0, 0));
  });

  it('opens in the chosen sky, then the normal spells follow', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const { sim } = createLevelMatch(withSettings({ startSky: 'storm' }, { seed }));
      expect(sim.weatherNow().kind).toBe(Sky.Storm);
      expect(sim.weatherNow().mix[Sky.Storm]).toBe(100); // already in it, not sliding in
    }
    const { sim } = createLevelMatch(withSettings({ startSky: 'mist', skies: ['dry'], spellSeconds: 30 }));
    for (let i = 0; i < 300; i++) sim.step();
    expect(sim.weatherNow().kind).toBe(Sky.Mist);
    for (let i = 0; i < 900; i++) sim.step();
    expect(sim.weatherNow().kind).toBe(Sky.Dry);
  });

  it('gives the client the same answers from the same data, and never touches the simulation Rng', () => {
    const doc = withSettings({ skies: ['dry', 'rain', 'dust'], spellSeconds: 40, startTime: 70, startSky: 'rain', lightMin: 10, lightMax: 90, windMin: 20, solarMax: 70 }, { seed: 4242 });
    const { sim } = createLevelMatch(doc);
    const client = new Weather();
    client.setClimate(climateOf(doc.climate!));
    for (let t = 0; t < 3000; t += 7) {
      sim.tick = t;
      client.update(doc.seed, t);
      expect(client.sunAt(t)).toBe(sim.sunNow());
      expect(client.kind).toBe(sim.weatherNow().kind);
      expect(client.windy(50)).toBe(sim.weatherNow().windy(50));
      expect(client.solar(client.sunAt(t))).toBe(sim.solarNow());
    }
    expect(sim.rng.nextU32()).toBe(new Rng(4242).nextU32());
  });

  it('sets the unit cap on the simulation, and absent means the game limit', () => {
    expect(createLevelMatch(withSettings(undefined, { unitCap: 7 })).sim.unitCap).toBe(7);
    expect(createLevelMatch(withSettings(undefined)).sim.unitCap).toBe(MAX_UNITS_PER_PLAYER);
  });
});
