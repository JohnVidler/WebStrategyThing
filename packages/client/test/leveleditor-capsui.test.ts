import { describe, expect, it } from 'vitest';
import { parseLevel, serialiseLevel } from '@wst/engine';
import { newLevel } from '../src/leveleditor/doc';
import { setLimited } from '../src/leveleditor/levelRules';
import { countCapsHtml, setDesignCap, setPartCap } from '../src/leveleditor/countCaps';
import { capProblem, partsLeft } from '../src/designer/shared';
import type { ClientState } from '../src/state';

describe('count caps in the editor', () => {
  it('sets, clamps and removes part and design caps, and the file round-trips', () => {
    let doc = newLevel(40, 40, 'Caps');
    doc = setPartCap(doc, 'gun.light', 2);
    doc = setPartCap(doc, 'nope', 2);
    doc = setDesignCap(doc, 99);
    expect(doc.limits).toEqual({ counts: { 'gun.light': 2 }, designs: 64 });
    expect(parseLevel(JSON.parse(serialiseLevel(doc))).doc!.limits).toEqual(doc.limits);
    expect(countCapsHtml(doc)).toContain('data-capval="gun.light"');
    doc = setPartCap(setDesignCap(doc, undefined), 'gun.light', undefined);
    expect(doc.limits).toBeUndefined();
  });

  it('unticking a part list keeps the caps', () => {
    let doc = setPartCap(newLevel(40, 40, 'Caps'), 'gun.light', 1);
    doc = setLimited(setLimited(doc, 'modules', true), 'modules', false);
    expect(doc.limits).toEqual({ counts: { 'gun.light': 1 } });
  });
});

describe('the Designer under count caps', () => {
  const state = { partLimits: { counts: { 'gun.light': 1 } }, myId: 1, blueprints: { ownedBy: () => [] } } as unknown as ClientState;
  it('shows the parts left and refuses a design over the cap', () => {
    expect(partsLeft(state, ['chassis.light'], 'gun.light')).toBe(1);
    expect(partsLeft(state, ['chassis.light', 'gun.light'], 'gun.light')).toBe(0);
    expect(partsLeft(state, [], 'cpu.basic')).toBeUndefined();
    expect(capProblem(state, 'X', ['chassis.light', 'gun.light', 'gun.light'])).toMatch(/at most 1 .* per design/);
    expect(capProblem(state, 'X', ['chassis.light', 'gun.light'])).toBeUndefined();
  });
});
