import { describe, expect, it } from 'vitest';
import {
  clampDayStart,
  clampUnitCap,
  climateOf,
  createLevelMatch,
  DAY_LENGTH,
  LEVEL_FORMAT,
  MAX_UNITS_PER_PLAYER,
  parseLevel,
  serialiseLevel,
  setLightRange,
  setStartSky,
  setTimeOfDay,
  setUnitCap,
  Sky,
  Weather,
  type LevelDoc,
} from '../src';

const minimal = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  format: LEVEL_FORMAT,
  version: 2,
  terrain: { rows: Array.from({ length: 24 }, () => '0'.repeat(24)) },
  factions: [{ slot: 1, kind: 'player' }],
  ...extra,
});

const docOf = (extra: Record<string, unknown> = {}): LevelDoc => parseLevel(minimal(extra)).doc!;

describe('level settings: time of day, light, opening sky and unit cap', () => {
  it('round-trips through the file text with a stable key order', () => {
    const doc = docOf({ unitCap: 120, climate: { dayStart: 90, dayFixed: true, lightMin: 15, lightMax: 60, startSky: 'storm', skies: ['dry'] } });
    expect(doc.unitCap).toBe(120);
    expect(doc.climate).toEqual({ skies: ['dry'], dayStart: 90, dayFixed: true, lightMin: 15, lightMax: 60, startSky: 'storm' });
    const text = serialiseLevel(doc);
    const back = parseLevel(JSON.parse(text));
    expect(back.warnings).toEqual([]);
    expect(back.doc).toEqual(doc);
    expect(serialiseLevel(back.doc!)).toBe(text);
    expect(Object.keys(JSON.parse(text).climate)).toEqual(['skies', 'dayStart', 'dayFixed', 'lightMin', 'lightMax', 'startSky']);
  });

  it('holds every field to its limits and drops what it cannot read', () => {
    const r = parseLevel(minimal({ unitCap: 9999, climate: { dayStart: 500, lightMin: 80, lightMax: 20, startSky: 'fog', dayFixed: 'yes' } }));
    expect(r.errors).toEqual([]);
    expect(r.doc!.unitCap).toBeUndefined(); // at the game's own limit is no cap
    expect(r.doc!.climate).toEqual({ dayStart: 119, lightMin: 20, lightMax: 80 });
    expect(r.warnings.join('\n')).toMatch(/startSky/);
    expect(r.warnings.join('\n')).toMatch(/dayFixed/);
    expect(docOf({ unitCap: -5 }).unitCap).toBe(1);
    expect(docOf({ unitCap: 'many' }).unitCap).toBeUndefined();
    expect(docOf({ climate: { dayStart: -3 } }).climate?.dayStart).toBe(0);
  });

  it('turns the level form into the simulation form (seconds into ticks, names into skies)', () => {
    const c = climateOf(docOf({ climate: { dayStart: 30, dayFixed: true, lightMin: 10, startSky: 'rain' } }).climate!);
    expect(c).toEqual({ dayStart: 300, dayFixed: true, lightMin: 10, startSky: Sky.Rain });
  });

  it('keeps the light inside the daylight range through a whole day', () => {
    const w = new Weather();
    w.setClimate({ lightMin: 30, lightMax: 70 });
    let lo = 100;
    let hi = 0;
    for (let t = 0; t < DAY_LENGTH * 2; t++) {
      const l = w.light(t);
      lo = Math.min(lo, l);
      hi = Math.max(hi, l);
    }
    expect(lo).toBe(30);
    expect(hi).toBe(70);
    // Solar panels still follow the sun itself, down to nothing at night.
    expect(w.sunRaw(DAY_LENGTH - 1)).toBe(0);
  });

  it('opens at the given time and can stop the cycle (a fixed night stays dark)', () => {
    const running = new Weather();
    running.setClimate({ dayStart: 420 }); // midday
    expect(running.light(0)).toBe(100);
    expect(running.light(420)).toBe(0); // half a day on: night
    const stopped = new Weather();
    stopped.setClimate({ dayStart: 1000, dayFixed: true });
    for (let t = 0; t < DAY_LENGTH * 3; t += 13) expect(stopped.light(t)).toBe(0);
    stopped.setClimate({ dayStart: 1000, dayFixed: true, lightMin: 12 });
    for (let t = 0; t < DAY_LENGTH * 3; t += 13) expect(stopped.light(t)).toBe(12);
    // The default climate is the natural cycle.
    expect(new Weather().light(0)).toBe(0);
    expect(new Weather().light(420)).toBe(100);
  });

  it('the simulation and a separate weather (the client) agree on light and sunlight', () => {
    const doc = docOf({ climate: { dayStart: 20, lightMin: 20, lightMax: 90, skies: ['rain'], startSky: 'dust' } });
    const { sim } = createLevelMatch(doc);
    const client = new Weather();
    client.setClimate(climateOf(doc.climate!));
    for (let t = 0; t < DAY_LENGTH; t += 11) {
      sim.tick = t;
      expect(sim.sunNow()).toBe(client.light(t));
      expect(sim.solarNow()).toBe((client.update(sim.config.seed, t), client.solar(client.sunRaw(t))));
    }
  });

  it('opens with the start sky and then follows the normal spells, without touching the random stream', () => {
    const doc = docOf({ climate: { startSky: 'mist', skies: ['storm'] } });
    const { sim } = createLevelMatch(doc);
    // The settings never draw from the simulation's random stream: the same level without them gives the same numbers.
    const plain = createLevelMatch(docOf()).sim;
    expect(sim.rng.nextU32()).toBe(plain.rng.nextU32());
    sim.tick = 0;
    expect(sim.weatherNow().kind).toBe(Sky.Mist);
    expect(sim.weatherNow().mix[Sky.Mist]).toBe(100);
    sim.tick = 3000; // long after the first spell
    sim.weather.setClimate(climateOf(doc.climate!));
    expect(sim.weatherNow().kind).toBe(Sky.Storm);
  });

  it('has pure edits for the editor that leave defaults out of the file', () => {
    let doc = docOf();
    doc = setTimeOfDay(doc, 130, true);
    expect(doc.climate).toEqual({ dayStart: 10, dayFixed: true });
    doc = setTimeOfDay(doc, 0, false);
    expect(doc.climate).toBeUndefined();
    doc = setLightRange(doc, 90, 10);
    expect(doc.climate).toEqual({ lightMin: 10, lightMax: 90 });
    doc = setLightRange(doc, 0, 100);
    expect(doc.climate).toBeUndefined();
    doc = setStartSky(doc, 'heat');
    expect(doc.climate).toEqual({ startSky: 'heat' });
    expect(setStartSky(doc, undefined).climate).toBeUndefined();
    doc = setUnitCap(doc, 50);
    expect(doc.unitCap).toBe(50);
    expect(setUnitCap(doc, MAX_UNITS_PER_PLAYER + 10).unitCap).toBeUndefined();
    expect(setUnitCap(doc, undefined).unitCap).toBeUndefined();
    expect(parseLevel(JSON.parse(serialiseLevel(doc))).doc).toEqual(doc);
    expect(clampDayStart(-1)).toBe(119);
    expect(clampUnitCap(0)).toBe(1);
  });
});
