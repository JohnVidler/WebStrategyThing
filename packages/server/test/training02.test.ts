import { describe, expect, it } from 'vitest';
import { TILE } from '@wst/engine';
import { HUMAN_OWNER } from '../src/levelMatch';
import { playTraining, type Training } from './trainingHarness';

/** Mission 2, Groundwork, played headless from its built file (scripts/tutorial/m2.mjs), with the orders a player gives. */
const start = () => playTraining('02-groundwork');
const bp = (t: Training, name: string) => t.sim.blueprints.find(HUMAN_OWNER, name)!.id;
const queue = (t: Training, n: number) => {
  for (let i = 0; i < n; i++) t.sim.enqueueProduction(HUMAN_OWNER, t.named('HQ'), bp(t, 'Harvester'));
};
const sendTully = (t: Training) => t.go([t.named('Tully')], 27, 13);
const silo = (t: Training, x = 27, y = 11) => t.sim.placeBlueprint(HUMAN_OWNER, bp(t, 'Resource Silo'), x, y, [t.named('Tully')], false);
/** Right-clicks the eastern field with a Harvester. */
const reassign = (t: Training, e = t.named('Harvester_One')) => {
  const f = t.sim.resource.dense.find((r) => Math.floor(t.sim.pos.f.x[r] / TILE) === 30 && Math.floor(t.sim.pos.f.y[r] / TILE) === 12)!;
  t.sim.issueOrder(HUMAN_OWNER, e, 30, 12, f, false);
};
const east = (t: Training, name: string) => t.ofClass(name).filter((e) => t.tileOf(e)[0] >= 25);
const explored = (t: Training, x: number, y: number) => (t.sim as unknown as { canSeeTile(o: number, x: number, y: number): boolean }).canSeeTile(HUMAN_OWNER, x + 0.5, y + 0.5);
const till = (t: Training, key: string, max: number) => {
  expect(t.runUntil(() => t.state(key) === 'done', max), `${key}: ${t.states()} harvested ${t.sim.harvested[HUMAN_OWNER]}`).toBe(true);
};

/** The steps as the lines ask, at a relaxed pace. Returns the tick the third Harvester appeared. */
function inOrder(t: Training) {
  expect(t.runUntil(() => t.state('grow') === 'shown', 600)).toBe(true);
  t.run(50);
  queue(t, 2);
  till(t, 'grow', 300);
  const three = t.sim.tick;
  // Tully is introduced and asked for before being sent.
  expect(t.runUntil(() => t.heard().includes('tully_go'), 300)).toBe(true);
  sendTully(t);
  till(t, 'look', 300);
  t.run(60);
  silo(t);
  till(t, 'silo', 900);
  t.run(60);
  // One order is enough, whatever the Harvester is carrying: a full one unloads first and then goes.
  reassign(t);
  till(t, 'reassign', 300);
  return three;
}

describe('Groundwork', () => {
  it('is won by doing the steps in order, with each line heard', () => {
    const t = start();
    const three = inOrder(t);
    till(t, 'bank', 3000);
    const banked = t.sim.tick;
    expect(t.runUntil(() => t.d.outcome === 'won', 300)).toBe(true);
    expect(t.heard()).toEqual(['welcome', 'harvester', 'matter_tile', 'first_load', 'grow', 'grow_done', 'builder', 'look', 'tully_go', 'tully_there', 'silo', 'tully_silo', 'reassign', 'reassign_done', 'bank', 'tully_done', 'done']);
    process.stdout.write(`Groundwork: third Harvester at ${three / 10} s, 1500 harvested at ${banked / 10} s (${(banked - three) / 10} s with three)\n`);
    expect(banked - three).toBeLessThanOrEqual(1800);
    expect(t.d.problems).toEqual([]);
  });

  it('measures three Harvesters bringing in 1500 with nothing else done', () => {
    const t = start();
    queue(t, 2);
    t.runUntil(() => (t.sim.harvested[HUMAN_OWNER] ?? 0) >= 1500, 4000);
    process.stdout.write(`Groundwork: three Harvesters queued at once, home fields only: 1500 after ${t.sim.tick / 10} s\n`);
    expect(t.sim.tick).toBeLessThanOrEqual(1800);
  });

  it('leaves the rich field unseen and unworked until the player sends somebody', () => {
    const t = start();
    queue(t, 2);
    t.run(1800);
    expect(east(t, 'Harvester')).toEqual([]);
    expect(explored(t, 30, 12)).toBe(false);
    expect(() => silo(t)).toThrow(/explored/);
    expect(t.state('reassign')).not.toBe('done');
  });

  it('does not count a Harvester the game moves by itself once the silo is up', () => {
    const t = start();
    queue(t, 2);
    sendTully(t);
    t.runUntil(() => explored(t, 28, 12), 200);
    silo(t);
    till(t, 'silo', 900);
    t.run(1500);
    expect(t.state('reassign')).toBe('shown');
    expect(east(t, 'Harvester')).toEqual([]);
  });

  it('powers a silo anywhere in the outlined region from the ready-made line', () => {
    const { x, y, w, h } = start().doc.regions.find((r) => r.name === 'East_Field')!;
    // The corners and the middles of the sides: the silo's centre tile is in the region.
    for (const [cx, cy] of [[x, y], [x + w - 1, y], [x, y + h - 1], [x + w - 1, y + h - 1], [x + w - 1, y + 5]]) {
      const t = start();
      t.go([t.named('Tully')], Math.min(cx, 30), cy);
      t.runUntil(() => explored(t, cx, cy), 300);
      const site = t.sim.placeBlueprint(HUMAN_OWNER, bp(t, 'Resource Silo'), cx - 1, cy - 1, [], false);
      t.run(2);
      expect(t.sim.networkFor(site)?.members, `silo at ${cx},${cy}`).toContain(t.named('HQ'));
    }
  });

  it('is won with the steps out of order: silo first, Harvesters last', () => {
    const t = start();
    sendTully(t);
    t.runUntil(() => explored(t, 28, 12), 200);
    silo(t);
    reassign(t);
    t.run(600);
    queue(t, 2);
    expect(t.runUntil(() => t.d.outcome === 'won', 4000), `${t.states()} ${t.sim.harvested[HUMAN_OWNER]}`).toBe(true);
    expect(t.states()).not.toMatch(/shown|hidden/);
    expect(t.heard().slice(-2)).toEqual(['tully_done', 'done']);
  });

  it('is won when 1500 is reached long before the last step', () => {
    const t = start();
    queue(t, 2);
    expect(t.runUntil(() => (t.sim.harvested[HUMAN_OWNER] ?? 0) >= 1500, 2500)).toBe(true);
    t.run(100);
    expect(t.d.outcome).not.toBe('won');
    sendTully(t);
    till(t, 'look', 300);
    silo(t);
    till(t, 'silo', 900);
    reassign(t);
    expect(t.runUntil(() => t.d.outcome === 'won', 600)).toBe(true);
    expect(t.heard()).not.toContain('bank');
    expect(t.state('bank')).toBe('done');
  });

  it('is not blocked by acting at once, before anything has been said', () => {
    const t = start();
    queue(t, 2);
    sendTully(t);
    t.runUntil(() => explored(t, 28, 12), 200);
    silo(t);
    till(t, 'silo', 900);
    reassign(t);
    expect(t.runUntil(() => t.d.outcome === 'won', 4000)).toBe(true);
  });

  it('tops up a player who has wasted the silo money', () => {
    const t = start();
    t.run(10);
    // Seven Builders nobody needs.
    for (let i = 0; i < 4; i++) t.sim.enqueueProduction(HUMAN_OWNER, t.named('HQ'), bp(t, 'Builder'));
    t.sim.issueStop(HUMAN_OWNER, t.named('Harvester_One'), false);
    const hold = () => t.ofClass('Harvester').forEach((e) => t.sim.issueStop(HUMAN_OWNER, e, false));
    for (let i = 0; i < 200 && !t.heard().includes('top_up'); i++) {
      hold();
      t.run(5);
    }
    expect(t.heard()).toContain('top_up');
    expect(t.sim.pool(HUMAN_OWNER)).toBeGreaterThanOrEqual(200);
  });

  it('keeps every unit charged: nothing runs flat or breaks down', () => {
    const t = start();
    queue(t, 2);
    sendTully(t);
    t.runUntil(() => explored(t, 28, 12), 200);
    silo(t);
    till(t, 'silo', 900);
    t.ofClass('Harvester').forEach((e) => reassign(t, e));
    t.run(6000);
    expect(t.ofClass('Harvester')).toHaveLength(3);
    expect(t.ofClass('Builder')).toHaveLength(1);
  });

  it('keeps hinting while the player waits', () => {
    const t = start();
    t.run(1500);
    expect(t.hints.filter((h) => h === 'grow_hint').length).toBeGreaterThanOrEqual(2);
  });
});
