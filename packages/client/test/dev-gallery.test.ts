import { describe, expect, it } from 'vitest';
import { parseLevel, serialiseLevel } from '@wst/engine';
import { cleanPortrait } from '@wst/engine';
import {
  ANNOTATED_TEXT,
  commsCue,
  emptyMission,
  missionMessage,
  sampleClasses,
  sampleLimits,
  sampleOverlays,
  samplePois,
  SAMPLE_CLASS_BASE,
  SAMPLE_OBJECTIVES,
  withObjective,
} from '../src/devGalleryLogic';
import { readOverlays } from '../src/overlays';
import { readPois } from '../src/poi';
import { updateObjectives } from '../src/objectives';
import { everythingLevel } from '../src/leveleditor/devSample';
import { missionProblems } from '../src/leveleditor/missionCheck';
import { setScript, triggerRows } from '../src/leveleditor/missionScript';

describe('gallery samples', () => {
  it('builds comms cues with and without a portrait', () => {
    const none = commsCue('bottom', 'Command', 'Hi');
    expect(none.kind === 'comms' && none.portrait).toBeUndefined();
    const pic = commsCue('modal', 'Mara', ANNOTATED_TEXT, 'mara.png', 30);
    expect(pic).toMatchObject({ kind: 'comms', mode: 'modal', portrait: 'mara.png', ticks: 30 });
    expect(pic.id).not.toBe(none.id);
  });

  it('lists objectives in each state the player can see, and not the hidden one', () => {
    const rows = updateObjectives(undefined, SAMPLE_OBJECTIVES).rows;
    expect(new Set(rows.map((r) => r.state))).toEqual(new Set(['open', 'done', 'failed']));
    expect(rows.some((r) => r.key === 'secret')).toBe(false);
    expect(withObjective(SAMPLE_OBJECTIVES, 'hq', 'done').find((o) => o.key === 'hq')?.state).toBe('done');
  });

  it('makes a mission message the client reads back whole, with a scene when asked', () => {
    const m = emptyMission();
    m.pois = samplePois({ x: 20, y: 20, radius: 10 }, 64, 48);
    m.overlays = sampleOverlays({ x: 20, y: 20, radius: 10 }, 64, 48);
    const msg = missionMessage({ ...m, scene: 'paused' });
    expect(msg.scene).toBe('paused');
    expect(readPois(msg.pois)).toHaveLength(5);
    expect(readOverlays(msg.overlays)).toHaveLength(4);
    expect(missionMessage(m).scene).toBeUndefined();
  });

  it('keeps every sample marker inside the map, including with the view at a corner', () => {
    for (const view of [{ x: 0, y: 0, radius: 12 }, { x: 63, y: 47, radius: 12 }, { x: 32, y: 24, radius: 30 }]) {
      for (const p of samplePois(view, 64, 48)) expect(p.x >= 0 && p.x < 64 && p.y >= 0 && p.y < 48).toBe(true);
      for (const o of sampleOverlays(view, 64, 48)) expect(o.x >= 0 && o.x < 64 && o.y >= 0 && o.y < 48).toBe(true);
    }
  });

  it('has sample limits and level classes covering each lock state', () => {
    const l = sampleLimits();
    expect(l.chassis.length).toBe(2);
    expect(Object.values(l.counts)).toEqual([1]);
    const classes = sampleClasses(1);
    expect(classes.every((c) => c.origin === 'level' && c.id >= SAMPLE_CLASS_BASE && c.parts.length === 2)).toBe(true);
    expect(new Set(classes.map((c) => c.lock))).toEqual(new Set(['design', 'script', 'both', undefined]));
    expect(classes.some((c) => c.barred)).toBe(true);
  });
});

describe('sample level with everything', () => {
  const doc = everythingLevel();

  it('has factions with colours, regions, markers, strings, a speaker table, limits and triggers', () => {
    expect(doc.factions.length).toBe(3);
    expect(new Set(doc.factions.map((f) => f.colour)).size).toBe(3);
    expect(doc.regions.map((r) => r.name)).toEqual(['Gate', 'Camp']);
    expect(doc.markers.length).toBe(3);
    expect(Object.keys(doc.strings)).toEqual(expect.arrayContaining(['briefing', 'mara', 'long']));
    expect(cleanPortrait(doc.speakers?.Mara ?? '')).toBe('mara.png');
    expect(doc.limits?.counts && Object.keys(doc.limits.counts).length).toBe(1);
    expect(triggerRows(doc).length).toBe(4);
  });

  it('compiles with no errors and survives a save and load', () => {
    expect(missionProblems(doc).filter((p) => p.level === 'error')).toEqual([]);
    // The check really looks at the script: a missing string is an error.
    expect(missionProblems(setScript(doc, 'on(Start, () => { comms(S_NOPE, BOTTOM); });')).some((p) => p.level === 'error')).toBe(true);
    const back = parseLevel(JSON.parse(serialiseLevel(doc)));
    expect(back.errors).toEqual([]);
    expect(back.doc?.speakers).toEqual(doc.speakers);
  });
});
