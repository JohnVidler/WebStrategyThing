import { describe, expect, it } from 'vitest';
import type { ClientMessage } from '@wst/engine';
import { PER_SECOND, UiThrottle, UiUsage } from '../src/uiUsed';

describe('uiUsed throttle', () => {
  it('lets the same thing through once a second', () => {
    const t = new UiThrottle();
    expect(t.allow('open:units', 0)).toBe(true);
    expect(t.allow('open:units', 999)).toBe(false);
    expect(t.allow('open:matter', 999)).toBe(true);
    expect(t.allow('open:units', 1000)).toBe(true);
  });

  it('lets at most four a second through in all', () => {
    const t = new UiThrottle();
    for (let i = 0; i < PER_SECOND; i++) expect(t.allow(`k${i}`, i * 10)).toBe(true);
    expect(t.allow('other', 500)).toBe(false);
    expect(t.allow('other', 1000)).toBe(true); // the first has aged out, and the refusal did not count
  });
});

describe('interface use', () => {
  const setup = () => {
    let now = 0;
    const sent: ClientMessage[] = [];
    const u = new UiUsage((m) => sent.push(m), () => now);
    return { u, sent, pass: (ms: number) => (now += ms) };
  };
  const view = (x: number, radius = 20) => () => ({ x, y: 0, radius });

  it('says nothing outside a mission', () => {
    const { u, sent } = setup();
    u.used('rally');
    u.selected(3);
    u.viewMoved(view(100));
    expect(sent).toEqual([]);
    u.mission(view(0));
    u.used('rally');
    expect(sent).toEqual([{ t: 'uiUsed', action: 'rally' }]);
    u.reset();
    u.used('saveGroup');
    expect(sent).toHaveLength(1);
  });

  it('reports a unit when it becomes the only one selected', () => {
    const { u, sent, pass } = setup();
    u.mission(view(0));
    u.selected(7);
    u.selected(7);
    pass(2000);
    u.selected(7); // still the same selection
    u.selected(-1);
    u.selected(7);
    expect(sent).toEqual([{ t: 'uiUsed', action: 'select', unit: 7 }, { t: 'uiUsed', action: 'select', unit: 7 }]);
  });

  it('reports the camera once, after a real move or zoom', () => {
    const { u, sent } = setup();
    u.mission(view(0));
    u.viewMoved(view(2));
    expect(sent).toHaveLength(0);
    u.viewPlaced(view(50)); // the drop-in framed the site
    u.viewMoved(view(52));
    expect(sent).toHaveLength(0);
    u.viewMoved(view(50, 12));
    u.viewMoved(view(90));
    expect(sent).toEqual([{ t: 'uiUsed', action: 'camera' }]);
  });

  it('sends the part', () => {
    const { u, sent } = setup();
    u.mission(view(0));
    u.used('open', 'comms');
    expect(sent).toEqual([{ t: 'uiUsed', action: 'open', part: 'comms' }]);
  });
});
