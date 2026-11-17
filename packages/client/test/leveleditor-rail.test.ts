import { describe, expect, it } from 'vitest';
import { afterEscape, afterMapPress, afterPick, clampRail, initialRail, parseRail, serialiseRail, togglePin, toggleSection } from '../src/leveleditor/rail';

describe('level editor rail', () => {
  it('opens a section, switches, and closes on a second click', () => {
    let s = toggleSection(initialRail, 'terrain');
    expect(s.open).toBe('terrain');
    s = toggleSection(s, 'units');
    expect(s.open).toBe('units');
    s = toggleSection(s, 'units');
    expect(s.open).toBeUndefined();
  });
  it('closes after a pick and a map press only when not pinned', () => {
    const open = toggleSection(initialRail, 'units');
    expect(afterPick(open).open).toBeUndefined();
    expect(afterMapPress(open).open).toBeUndefined();
    const pinned = togglePin(open);
    expect(afterPick(pinned).open).toBe('units');
    expect(afterMapPress(pinned).open).toBe('units');
  });
  it('Escape closes even a pinned panel and keeps the pin', () => {
    const s = afterEscape(togglePin(toggleSection(initialRail, 'markup')));
    expect(s.open).toBeUndefined();
    expect(s.pinned).toBe(true);
  });
  it('drops an open section that disappeared', () => {
    const s = toggleSection(initialRail, 'gone');
    expect(clampRail(s, ['terrain']).open).toBeUndefined();
    expect(clampRail(s, ['gone']).open).toBe('gone');
  });
  it('remembers the last section and pin, and survives bad storage', () => {
    const ids = ['terrain', 'units'];
    const text = serialiseRail(togglePin(toggleSection(initialRail, 'units')), undefined);
    expect(parseRail(text, ids)).toEqual({ last: 'units', pinned: true });
    expect(parseRail(serialiseRail(initialRail, 'terrain'), ids).last).toBe('terrain');
    expect(parseRail(text, ['terrain']).last).toBeUndefined();
    expect(parseRail('not json', ids)).toEqual({ last: undefined, pinned: false });
    expect(parseRail(null, ids)).toEqual({ last: undefined, pinned: false });
  });
});
