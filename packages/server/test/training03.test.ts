import { describe, expect, it } from 'vitest';
import { HUMAN_OWNER } from '../src/levelMatch';
import { playTraining, type Training } from './trainingHarness';

/** Mission 3, Power Up, played headless from its built file (scripts/tutorial/m3.mjs), with the orders a player gives. */
const start = () => playTraining('03-power-up');
const bp = (t: Training, name: string) => t.sim.blueprints.find(HUMAN_OWNER, name)!.id;
const energy = (t: Training, e: number) => t.sim.energy.f.amount[e];
const canSee = (t: Training, x: number, y: number) => (t.sim as unknown as { canSeeTile(o: number, x: number, y: number): boolean }).canSeeTile(HUMAN_OWNER, x + 0.5, y + 0.5);
/** Places a building for Tully, as the build menu does. */
const build = (t: Training, name: string, x: number, y: number) => t.sim.placeBlueprint(HUMAN_OWNER, bp(t, name), x, y, [t.named('Tully')], false);
const queueScout = (t: Training) => t.sim.enqueueProduction(HUMAN_OWNER, t.named('Outpost_Factory'), bp(t, 'Scout'));
const openEnergy = (t: Training) => t.d.uiUsed(HUMAN_OWNER, 'open', 'energy');
const till = (t: Training, key: string, max: number, state = 'done') => {
  expect(t.runUntil(() => t.state(key) === state, max), `${key} at ${t.sim.tick / 10} s: ${t.states()}`).toBe(true);
};
const PYLON = [13, 8] as const;
const rescueWith = (t: Training, name = 'Tully') => {
  // As a player would: a moment after the alarm.
  t.run(20);
  const s = t.named('Stranded');
  const [x, y] = t.tileOf(s);
  t.sim.issueOrder(HUMAN_OWNER, t.named(name), x, y, s, false);
};

/** The steps as the lines ask, at a beginner's pace. Returns when each was done, in seconds. */
function inOrder(t: Training, rescue = true) {
  const at: Record<string, number> = {};
  const note = (key: string) => (at[key] = t.sim.tick / 10);
  t.run(60);
  queueScout(t);
  till(t, 'read', 400, 'shown');
  t.run(200);
  openEnergy(t);
  till(t, 'read', 20);
  till(t, 'link', 20, 'shown');
  t.run(80);
  build(t, 'Power Pylon', ...PYLON);
  till(t, 'link', 600);
  note('link');
  till(t, 'proof', 900);
  note('proof');
  till(t, 'steam', 100, 'shown');
  t.run(80);
  build(t, 'Steam Plant', 23, 10);
  till(t, 'steam', 900);
  note('steam');
  till(t, 'turbine', 400, 'shown');
  note('night step');
  t.run(80);
  build(t, 'Wind Turbine', 10, 4);
  till(t, 'turbine', 1500);
  note('turbine');
  build(t, 'Small Energy Storage', 12, 7);
  till(t, 'storage', 1500);
  note('storage');
  till(t, 'pad', 100, 'shown');
  t.run(50);
  build(t, 'Charging Pad', 19, 9);
  till(t, 'pad', 1500);
  note('pad');
  if (rescue) {
    till(t, 'rescue', 400, 'shown');
    t.run(60);
    rescueWith(t);
    till(t, 'rescue', 600);
    note('rescue');
  }
  return at;
}

describe('Power Up', () => {
  it('is won by doing the steps in order, with each line heard', () => {
    const t = start();
    const at = inOrder(t);
    expect(t.runUntil(() => t.d.outcome === 'won', 400)).toBe(true);
    process.stdout.write(`Power Up in order (s): ${JSON.stringify(at)}; won at ${t.sim.tick / 10}\n`);
    const said = t.heard().filter((k) => k !== 'sunset' && k !== 'night');
    expect(said).toEqual(['welcome', 'tully_dark', 'read', 'gap', 'link', 'tully_link', 'proof', 'tully_lights', 'pip_out', 'steam', 'tully_steam', 'wind', 'tully_night', 'charge', 'charge_low', 'charge_far', 'stranded', 'rescued', 'pip_charge', 'done']);
    expect(t.d.problems).toEqual([]);
  });

  it('keeps the outpost factory dark and empty until it is linked, then turns out the queued Scout', () => {
    const t = start();
    const f = t.named('Outpost_Factory');
    queueScout(t);
    t.run(600);
    expect(energy(t, f)).toBe(0);
    expect(t.ofClass('Scout')).toHaveLength(3);
    expect(t.sim.networkFor(f)?.members).not.toContain(t.named('HQ'));
    build(t, 'Power Pylon', ...PYLON);
    let linkedAt = 0;
    expect(t.runUntil(() => ((linkedAt ||= t.sim.networkFor(f)?.members.includes(t.named('HQ')) && !t.sim.isSite(t.ofClass('Power Pylon')[0]) ? t.sim.tick : 0), t.ofClass('Scout').length === 4), 900)).toBe(true);
    process.stdout.write(`Power Up: queued Scout out ${(t.sim.tick - linkedAt) / 10} s after the pylon was finished\n`);
  });

  it('links both sides with a pylon on every tile of the outlined gap', () => {
    const { x, y, w, h } = start().doc.regions.find((r) => r.name === 'Gap')!;
    const bad: string[] = [];
    for (let j = y; j < y + h; j++) {
      for (let i = x; i < x + w; i++) {
        const t = start();
        t.run(4);
        const site = build(t, 'Power Pylon', i, j);
        expect(t.runUntil(() => !t.sim.isSite(site), 600), `pylon at ${i},${j}`).toBe(true);
        t.run(2);
        if (!t.sim.networkFor(t.named('Outpost_Factory'))?.members.includes(t.named('HQ'))) bad.push(`${i},${j}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('powers a Steam Plant on either vent, and only counts one that is on a vent', () => {
    const t = start();
    build(t, 'Power Pylon', ...PYLON);
    t.run(200);
    const off = build(t, 'Steam Plant', 22, 10);
    t.runUntil(() => !t.sim.isSite(off), 900);
    t.run(10);
    expect(t.sim.ventsUnder[off]).toBe(0);
    expect(t.state('steam')).not.toBe('done');
    const on = build(t, 'Steam Plant', 23, 10);
    till(t, 'steam', 900);
    t.run(2);
    expect(t.sim.ventsUnder[on]).toBe(1);
  });

  it('still has a vent to use when something else was built over the near one', () => {
    const t = start();
    // Any building may be placed over a vent: the second vent keeps that from being a dead end.
    const site = build(t, 'Power Pylon', 23, 10);
    t.runUntil(() => !t.sim.isSite(site), 900);
    expect(() => build(t, 'Steam Plant', 23, 10)).toThrow();
    build(t, 'Power Pylon', ...PYLON);
    t.run(300);
    t.go([t.named('Tully')], 32, 22);
    expect(t.runUntil(() => canSee(t, 33, 22), 300)).toBe(true);
    build(t, 'Steam Plant', 33, 22);
    till(t, 'steam', 900);
  });

  it('completes nothing by itself for a player who only waits, and moves the lines on', () => {
    const t = start();
    t.run(3000);
    expect(t.states()).not.toMatch(/:done/);
    expect(t.heard()).toEqual(expect.arrayContaining(['welcome', 'tully_dark', 'read', 'gap', 'link', 'tully_link']));
    expect(t.hints.filter((h) => h === 'link_hint').length).toBeGreaterThanOrEqual(2);
    // The parked Scouts neither leave nor break down while they wait for a pad.
    expect(energy(t, t.named('Pip'))).toBeGreaterThan(0);
    expect(t.ofClass('Scout')).toHaveLength(3);
  });

  it('is won with the steps out of order, and the Energy list never opened', () => {
    const t = start();
    build(t, 'Charging Pad', 19, 9);
    t.run(300);
    build(t, 'Wind Turbine', 10, 4);
    t.run(300);
    build(t, 'Small Energy Storage', 12, 7);
    t.run(300);
    build(t, 'Power Pylon', ...PYLON);
    t.run(300);
    build(t, 'Steam Plant', 23, 10);
    t.run(300);
    queueScout(t);
    // With the pad up the stranded Scout is flattened as soon as Marlow has finished; nobody helps it.
    expect(t.runUntil(() => t.d.outcome === 'won', 2000), t.states()).toBe(true);
    expect(t.state('rescue')).toBe('failed');
    expect(t.heard()).toContain('stranded_lost');
    // Pip only gives thanks for a Scout that was saved.
    expect(t.heard()).not.toContain('pip_charge');
    expect(t.heard().at(-1)).toBe('done');
  });

  it('is won by the same orders given at once', () => {
    const t = start();
    queueScout(t);
    build(t, 'Power Pylon', ...PYLON);
    t.run(150);
    build(t, 'Steam Plant', 23, 10);
    t.run(150);
    build(t, 'Wind Turbine', 10, 4);
    t.run(200);
    build(t, 'Small Energy Storage', 12, 7);
    t.run(200);
    build(t, 'Charging Pad', 19, 9);
    till(t, 'rescue', 900, 'shown');
    rescueWith(t, 'Harvester_One');
    expect(t.runUntil(() => t.d.outcome === 'won', 900), t.states()).toBe(true);
    expect(t.state('rescue')).toBe('done');
  });

  it('keeps the arrow over the stranded Scout when the pad is finished during the rescue', () => {
    const t = start();
    queueScout(t);
    build(t, 'Power Pylon', ...PYLON);
    t.run(150);
    build(t, 'Steam Plant', 23, 10);
    t.run(150);
    build(t, 'Wind Turbine', 10, 4);
    t.run(200);
    build(t, 'Small Energy Storage', 12, 7);
    till(t, 'rescue', 900, 'shown');
    build(t, 'Charging Pad', 19, 9);
    till(t, 'pad', 900);
    t.run(5);
    expect(t.d.overlays.filter((o) => o.kind === 'arrow').map((o) => o.unit)).toEqual([t.named('Stranded')]);
  });

  it('can be built by night as well as by day', () => {
    const t = start();
    build(t, 'Power Pylon', ...PYLON);
    t.run(850);
    expect(t.sim.tick % 1200).toBeGreaterThan(840);
    const sites = [build(t, 'Wind Turbine', 10, 4), build(t, 'Small Energy Storage', 12, 7)];
    const from = t.sim.tick;
    expect(t.runUntil(() => sites.every((e) => !t.sim.isSite(e)), 900)).toBe(true);
    process.stdout.write(`Power Up: turbine and storage built by night in ${(t.sim.tick - from) / 10} s\n`);
  });

  it('sends the parked Scouts to the new pad by themselves', () => {
    const t = start();
    build(t, 'Power Pylon', ...PYLON);
    t.run(200);
    const pad = build(t, 'Charging Pad', 19, 9);
    expect(t.runUntil(() => !t.sim.isSite(pad), 600)).toBe(true);
    expect(t.runUntil(() => energy(t, t.named('Pip')) > 300 && energy(t, t.named('Scout_Two')) > 300, 900)).toBe(true);
  });
});

