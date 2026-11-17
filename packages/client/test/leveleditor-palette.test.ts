import { describe, expect, it } from 'vitest';
import { addPaletteSection, allPaletteItems, onPaletteChange, PALETTE, sectionsHtml, setPaletteItems, type PaletteItem } from '../src/leveleditor/palette';
import { iconOf, setClassIconSource } from '../src/leveleditor/paletteIcons';

const extra = (id: string): PaletteItem => ({ id, label: id, title: `Item ${id}`, swatch: '#123456', place: { type: 'unit', name: id } });

describe('palette layout', () => {
  it('has a section per kind of thing, each with a header, a count and a grid of labelled items', () => {
    const html = sectionsHtml(() => false);
    for (const s of PALETTE) expect(html).toContain(`data-section="${s.id}"`);
    expect(html.match(/<section class="le-sect"/g)?.length).toBe(PALETTE.length);
    expect(html.match(/<h4 class="le-sect-h">/g)?.length).toBe(PALETTE.length);
    const items = allPaletteItems();
    expect(html.match(/class="le-item"/g)?.length).toBe(items.length);
    for (const i of items) {
      expect(i.title.length).toBeGreaterThan(0);
      expect(html).toContain(`data-item="${i.id}"`);
    }
  });

  it('marks the chosen item pressed and places extras under their section', () => {
    const html = sectionsHtml((i) => i.id === 'lava', { markup: '<p id="x">layers</p>' });
    expect(html.match(/aria-pressed="true"/g)?.length).toBe(1);
    expect(html.indexOf('id="x"')).toBeGreaterThan(html.indexOf('data-section="markup"'));
  });

  it('has an icon for every built-in item, and a glyph fallback when a class cannot be drawn', () => {
    for (const s of PALETTE) for (const i of s.items) expect(i.icon, i.id).toBeDefined();
    const unit = PALETTE.find((s) => s.id === 'units')!.items[0];
    setClassIconSource(undefined);
    expect(iconOf(unit)).toBeUndefined(); // no renderer: the glyph tile stays
    setClassIconSource(async () => 'data:image/png;base64,AAAA');
    const made = iconOf(unit);
    expect(made).toBeInstanceOf(Promise);
    expect(iconOf(unit)).toBe(made); // cached, not drawn again
    setClassIconSource(undefined);
  });
});

describe('palette section data API', () => {
  it('adds items at the end of a section for a source, replaces them, and removes them', () => {
    const units = PALETTE.find((s) => s.id === 'units')!;
    const base = units.items.length;
    let calls = 0;
    const off = onPaletteChange(() => calls++);
    setPaletteItems('classes', 'units', [extra('a'), extra('b')]);
    expect(units.items.length).toBe(base + 2);
    expect(units.items.slice(-2).map((i) => i.id)).toEqual(['a', 'b']);
    setPaletteItems('classes', 'units', [extra('c')]);
    expect(units.items.length).toBe(base + 1);
    setPaletteItems('other', 'units', [extra('d')]);
    expect(units.items.length).toBe(base + 2);
    setPaletteItems('classes', 'units', []);
    setPaletteItems('other', 'units', []);
    expect(units.items.length).toBe(base);
    expect(calls).toBe(5);
    off();
    setPaletteItems('nobody', 'no-such-section', [extra('z')]);
    expect(calls).toBe(5);
  });

  it('adds a new section before another, and replaces an existing one by id', () => {
    const before = PALETTE.map((s) => s.id);
    addPaletteSection({ id: 'level', label: 'Level classes', emptyNote: 'None yet', items: [extra('q')] }, 'markup');
    const ids = PALETTE.map((s) => s.id);
    expect(ids.indexOf('level')).toBe(ids.indexOf('markup') - 1);
    expect(sectionsHtml(() => false)).toContain('data-item="q"');
    addPaletteSection({ id: 'level', label: 'Level classes', emptyNote: 'None yet', items: [] });
    expect(PALETTE.find((s) => s.id === 'level')!.items).toEqual([]);
    expect(sectionsHtml(() => false)).toContain('None yet');
    expect(before.length + 1).toBe(PALETTE.length);
  });
});
