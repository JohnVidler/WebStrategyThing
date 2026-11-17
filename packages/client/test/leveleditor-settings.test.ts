import { describe, expect, it } from 'vitest';
import { MAX_UNITS_PER_PLAYER, parseLevel, serialiseLevel, type LevelDoc } from '@wst/engine';
import { newLevel } from '../src/leveleditor/doc';
import {
  isNaturalSky,
  namedObjects,
  rangeOf,
  renameInConditions,
  setCondition,
  setConditionName,
  setConditionRegion,
  setConditionHold,
  setConditionSeconds,
  setDayCycle,
  setFog,
  setNaturalSky,
  setRange,
  setSeed,
  setSkyWeight,
  setSpellSeconds,
  setStartSky,
  setStartTime,
  setUnitCap,
  settingsWarnings,
  skyWeights,
  timeWord,
} from '../src/leveleditor/levelSettings';
import { followRenames } from '../src/leveleditor/rename';
import { settingsHtml } from '../src/leveleditor/settingsPanel';

function level(): LevelDoc {
  const doc = newLevel(40, 40, 'Settings');
  return {
    ...doc,
    factions: [...doc.factions, { slot: 2, name: 'Raiders', colour: 0xff6b5b, kind: 'scripted' as const, team: 0, matter: 0, start: { type: 'none' as const } }],
    objects: [
      { type: 'unit', owner: 2, class: 'Laser Turret', x: 30, y: 30, hp: 100, energy: 100, name: 'Gate_Turret' },
      { type: 'unit', owner: 2, class: 'Laser Turret', x: 32, y: 30, hp: 100, energy: 100, name: 'Second' },
    ],
    regions: [{ name: 'Goal', x: 20, y: 20, w: 4, h: 4 }, { name: 'Pass', x: 5, y: 20, w: 4, h: 4 }],
  };
}

/** Writes a document out and reads it back: what the editor saves and the game loads. */
const roundTrip = (doc: LevelDoc): LevelDoc => {
  const back = parseLevel(JSON.parse(serialiseLevel(doc)));
  expect(back.warnings).toEqual([]);
  return back.doc!;
};

describe('weather settings', () => {
  it('a new level has the natural sky; turning it off lists a mix and turning it on clears the whole weather', () => {
    let doc = level();
    expect(isNaturalSky(doc)).toBe(true);
    doc = setNaturalSky(doc, false);
    expect(isNaturalSky(doc)).toBe(false);
    expect(skyWeights(doc).dry).toBeGreaterThan(skyWeights(doc).storm);
    doc = setSpellSeconds(setRange(setRange(setStartSky(doc, 'storm'), 'wind', 10, 40), 'solar', 20, 90), 60);
    expect(roundTrip(doc).climate).toMatchObject({ spellSeconds: 60, windMin: 10, windMax: 40, solarMin: 20, solarMax: 90, startSky: 'storm' });
    const day = setStartTime(setDayCycle(doc, false), 84);
    const cleared = setNaturalSky(day, true);
    // The time of day is not weather: it stays when the sky goes back to natural.
    expect(cleared.climate).toEqual({ startTime: 84, dayCycle: false });
  });

  it('weights repeat a sky in the list, and weight 0 forbids it; all at 0 is the natural mix', () => {
    let doc = setNaturalSky(level(), false);
    for (const s of ['dry', 'rain', 'storm', 'heat', 'dust', 'mist']) doc = setSkyWeight(doc, s, s === 'mist' ? 3 : s === 'dry' ? 1 : 0);
    expect(doc.climate!.skies).toEqual(['dry', 'mist', 'mist', 'mist']);
    expect(skyWeights(roundTrip(doc))).toMatchObject({ dry: 1, mist: 3, rain: 0, storm: 0 });
    expect(setSkyWeight(doc, 'mist', 99).climate!.skies!.filter((s) => s === 'mist')).toHaveLength(10);
    doc = setSkyWeight(setSkyWeight(doc, 'dry', 0), 'mist', 0);
    expect(doc.climate?.skies).toBeUndefined();
    expect(isNaturalSky(doc)).toBe(true);
    expect(setSkyWeight(doc, 'hail', 3)).toBe(doc);
  });

  it('an alias in an older file counts for its sky', () => {
    const doc = { ...level(), climate: { skies: ['clear', 'heatwave', 'heatwave'] } } as LevelDoc;
    expect(skyWeights(doc)).toMatchObject({ dry: 1, heat: 2 });
  });

  it('two-ended ranges put the ends in order, clamp, and store the whole scale as no limit', () => {
    let doc = setRange(level(), 'wind', 70, 20);
    expect(rangeOf(doc, 'wind')).toEqual([20, 70]);
    expect(roundTrip(doc).climate).toEqual({ windMin: 20, windMax: 70 });
    doc = setRange(doc, 'wind', -5, 500);
    expect(doc.climate).toBeUndefined();
    expect(rangeOf(doc, 'light')).toEqual([0, 100]);
    expect(setRange(level(), 'light', 0, 100)).toEqual(level());
  });

  it('edits that change nothing give back the very same document', () => {
    const doc = level();
    expect(setNaturalSky(doc, true)).toBe(doc);
    expect(setRange(doc, 'solar', 0, 100)).toBe(doc);
    expect(setStartTime(doc, 0)).toBe(doc);
    expect(setDayCycle(doc, true)).toBe(doc);
    expect(setFog(doc, true)).toBe(doc);
    expect(setSeed(doc, doc.seed)).toBe(doc);
    expect(setUnitCap(doc, undefined)).toBe(doc);
    expect(setUnitCap(doc, MAX_UNITS_PER_PLAYER)).toBe(doc);
    expect(setStartSky(doc, undefined)).toBe(doc);
  });
});

describe('time of day and the other settings', () => {
  it('start time, a stopped cycle and the daylight range round-trip', () => {
    const doc = setRange(setDayCycle(setStartTime(level(), 100), false), 'light', 15, 70);
    expect(doc.climate).toEqual({ startTime: 100, dayCycle: false, lightMin: 15, lightMax: 70 });
    expect(roundTrip(doc)).toEqual(doc);
    expect(setStartTime(doc, 9999).climate!.startTime).toBe(119);
    expect(timeWord(0)).toBe('Sunrise');
    expect(timeWord(45)).toBe('Midday');
    expect(timeWord(110)).toBe('Night');
  });

  it('fog, seed and unit cap', () => {
    let doc = setFog(level(), false);
    expect(roundTrip(doc).fog).toBe(false);
    doc = setSeed(doc, 123456);
    expect(roundTrip(doc).seed).toBe(123456);
    expect(setSeed(doc, -4).seed).toBe(0);
    expect(setSeed(doc, 5e12).seed).toBeLessThanOrEqual(2147483647);
    doc = setUnitCap(doc, 40);
    expect(roundTrip(doc).unitCap).toBe(40);
    expect(setUnitCap(doc, 0).unitCap).toBe(1);
    expect(setUnitCap(doc, undefined).unitCap).toBeUndefined();
  });

  it('the panel offers every setting and shows the level values', () => {
    const html = settingsHtml(setUnitCap(setRange(setStartTime(setNaturalSky(level(), false), 42), 'light', 10, 60), 30));
    for (const id of ['le-natural', 'le-spell', 'le-startsky', 'le-time', 'le-cycle', 'le-fog', 'le-cap', 'le-wseed', 'le-wseed-new', 'data-cond="victory"', 'data-cond="defeat"', 'data-range="wind"', 'data-range="solar"', 'data-range="light"']) expect(html).toContain(id);
    expect(html).toContain('Midday');
    expect(html).toContain('10 to 60');
    expect(html).toContain('value="30"');
    // The natural sky greys the weather out and hides the spell controls.
    const natural = settingsHtml(level());
    expect(natural).not.toContain('id="le-spell"');
    expect(natural).toContain('Natural sky');
  });
});

describe('victory and defeat presets', () => {
  it('every preset can be chosen, takes its parameter from the level, and round-trips', () => {
    for (const key of ['victory', 'defeat'] as const) {
      let doc = level();
      let r = setCondition(doc, key, 'survive');
      doc = setConditionSeconds(r.doc, key, 300);
      expect(roundTrip(doc)[key]).toEqual({ type: 'survive', seconds: 300 });
      r = setCondition(doc, key, 'destroy-named');
      expect(r.doc[key]).toEqual({ type: 'destroy-named', names: ['Gate_Turret'] });
      doc = setConditionName(r.doc, key, 'Second', true);
      expect(roundTrip(doc)[key]).toEqual({ type: 'destroy-named', names: ['Gate_Turret', 'Second'] });
      expect(setConditionName(setConditionName(doc, key, 'Second', false), key, 'Gate_Turret', false)[key]).toEqual({ type: 'destroy-named', names: ['Gate_Turret'] }); // the last one stays
      r = setCondition(doc, key, 'reach-region');
      expect(r.doc[key]).toEqual({ type: 'reach-region', region: 'Goal' });
      doc = setConditionRegion(r.doc, key, 'Pass');
      expect(roundTrip(doc)[key]).toEqual({ type: 'reach-region', region: 'Pass' });
      expect(setConditionRegion(doc, key, 'Nowhere')).toBe(doc);
      // Holding the region for a time survives a round trip, a region change and a rename; 0 takes it away again.
      doc = setConditionHold(doc, key, 45);
      expect(roundTrip(doc)[key]).toEqual({ type: 'reach-region', region: 'Pass', hold: 45 });
      expect(setConditionRegion(doc, key, 'Goal')[key]).toEqual({ type: 'reach-region', region: 'Goal', hold: 45 });
      expect(roundTrip(setConditionHold(doc, key, 0))[key]).toEqual({ type: 'reach-region', region: 'Pass' });
      expect(setConditionHold(doc, key, 99_999)[key]).toEqual({ type: 'reach-region', region: 'Pass', hold: 3600 });
      doc = setConditionHold(doc, key, 0);
      doc = setCondition(doc, key, 'script').doc;
      expect(roundTrip(doc)[key]).toEqual({ type: 'script' });
      expect(setCondition(doc, key, 'eliminate').doc[key]).toEqual({ type: 'eliminate' });
    }
  });

  it('refuses a preset that needs a name or a region the level does not have', () => {
    const bare = newLevel(40, 40, 'Bare');
    const a = setCondition(bare, 'victory', 'destroy-named');
    expect(a.doc).toBe(bare);
    expect(a.error).toMatch(/name/i);
    const b = setCondition(bare, 'defeat', 'reach-region');
    expect(b.doc).toBe(bare);
    expect(b.error).toMatch(/region/i);
    expect(namedObjects(level())).toEqual(['Gate_Turret', 'Second']);
  });

  it('follows renames of the regions and objects it uses, and warns when they are gone', () => {
    let doc = setCondition(setCondition(level(), 'victory', 'destroy-named').doc, 'defeat', 'reach-region').doc;
    const renamed = followRenames(doc, { ...doc, regions: doc.regions.map((r) => (r.name === 'Goal' ? { ...r, name: 'Finish' } : r)), objects: doc.objects.map((o) => (o.type === 'unit' && o.name === 'Gate_Turret' ? { ...o, name: 'Gate_Gun' } : o)) });
    expect(renamed.victory).toEqual({ type: 'destroy-named', names: ['Gate_Gun'] });
    expect(renamed.defeat).toEqual({ type: 'reach-region', region: 'Finish' });
    expect(renameInConditions(doc, [])).toBe(doc);
    expect(settingsWarnings(renamed)).toEqual([]);
    doc = { ...doc, regions: [], objects: [] };
    const warnings = settingsWarnings(doc);
    expect(warnings.some((w) => w.includes('Gate_Turret'))).toBe(true);
    expect(warnings.some((w) => w.includes('Goal'))).toBe(true);
  });

  it('warns about rules that cannot work together', () => {
    const doc = level();
    expect(settingsWarnings(doc)).toEqual([]);
    expect(settingsWarnings(setCondition(doc, 'victory', 'script').doc).some((w) => w.includes('Script only'))).toBe(true);
    const timed = setConditionSeconds(setCondition(setCondition(doc, 'victory', 'survive').doc, 'defeat', 'survive').doc, 'defeat', 100);
    expect(settingsWarnings(timed).some((w) => w.includes('never be won'))).toBe(true);
    expect(settingsWarnings(setConditionSeconds(timed, 'victory', 50))).toEqual([]);
    expect(settingsWarnings(setRange(doc, 'light', 40, 40)).some((w) => w.includes('held at 40'))).toBe(true);
  });
});

describe('weather preview', () => {
  it('forces the chosen sky and light on a client state only, and holds light to the daylight range', async () => {
    const { applyPreview, previewDaylight, NO_PREVIEW } = await import('../src/leveleditor/weatherPreview');
    const { ClientState } = await import('../src/state');
    const { Sky } = await import('@wst/engine');
    const { newLevel } = await import('../src/leveleditor/doc');
    const { setRange } = await import('../src/leveleditor/levelSettings');
    const doc = newLevel(40, 40);
    const state = new ClientState();
    expect(applyPreview(state, doc, { sky: 'storm', light: 'night' }, false)).toEqual({ skipped: false });
    expect(state.devSky).toBe(Sky.Storm);
    expect(state.daylight).toBe(0);
    // Reduce motion: light only, the sky stays clear.
    applyPreview(state, doc, { sky: 'rain', light: 'dusk' }, true);
    expect(state.devSky).not.toBe(Sky.Rain);
    expect(state.daylight).toBe(30);
    applyPreview(state, doc, NO_PREVIEW, false);
    expect(state.daylight).toBe(100);
    expect(previewDaylight(setRange(doc, 'light', 20, 60), 'night')).toBe(20);
    expect(previewDaylight(setRange(doc, 'light', 20, 60), 'day')).toBe(60);
    expect(doc.climate).toBeUndefined(); // nothing is saved in the level
  });
});
