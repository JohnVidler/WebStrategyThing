import { afterEach, describe, expect, it, vi } from 'vitest';
import { SoundPlayer, type SoundOutcome } from '../src/sound';
import { SoundBank } from '../src/soundbank';
import { SHARE_HIGH, SHARE_LOW, SHARE_NORMAL, slotOf, SoundBudget } from '../src/soundBudget';

/** Takes voices of `tag` until refused; returns how many were allowed. */
function fill(budget: SoundBudget, tag: string): number {
  const slot = slotOf(tag)!;
  let n = 0;
  for (; budget.admits(slot); n++) budget.take(slot);
  return n;
}

describe('slotOf', () => {
  it('counts only world one-shots', () => {
    for (const tag of ['alert.attack', 'ui.click', 'select.unit', 'order.move', 'voice.scout.yes', 'ambient.bed', 'sting.win', 'unit.move_loop', 'unit.move_loop.air']) expect(slotOf(tag), tag).toBeUndefined();
    for (const tag of ['combat.shot', 'death.unit', 'unit.spawn', 'building.complete']) expect(slotOf(tag), tag).toBeDefined();
  });

  it('gives each tag its priority, taking it from the start of the tag', () => {
    expect(slotOf('combat.hit')!.share).toBe(SHARE_LOW);
    expect(slotOf('combat.hit_building')!.share).toBe(SHARE_LOW);
    expect(slotOf('unit.charge')!.share).toBe(SHARE_LOW);
    expect(slotOf('unit.charged')!.share).toBe(SHARE_NORMAL);
    expect(slotOf('combat.shot.gun')!.share).toBe(SHARE_NORMAL);
    expect(slotOf('combat.shot.rail')!.share).toBe(SHARE_HIGH);
    expect(slotOf('death.building_large')!.share).toBe(SHARE_HIGH);
    expect(slotOf('death.own')!.share).toBe(SHARE_NORMAL);
    expect(slotOf('death.enemy')!.share).toBe(SHARE_NORMAL);
  });

  it('counts units and buildings together', () => {
    expect(slotOf('unit.spawn')!.group).toBe(slotOf('building.complete')!.group);
  });
});

describe('SoundBudget', () => {
  it('lets the low priority ones drop first in a group', () => {
    const budget = new SoundBudget();
    expect(fill(budget, 'combat.hit')).toBe(5);
    expect(fill(budget, 'combat.shot.gun')).toBe(3);
    expect(fill(budget, 'combat.tesla')).toBe(2);
    expect(budget.count(0)).toBe(10);
  });

  it('caps all the world sounds together', () => {
    const budget = new SoundBudget();
    fill(budget, 'combat.tesla');
    fill(budget, 'death.unit');
    expect(fill(budget, 'unit.spawn')).toBe(0); // 16 of 20: the normal share is used up
    expect(fill(budget, 'building.complete')).toBe(0);
    expect(budget.total).toBe(16);
  });

  it('frees a voice when one is released, and counts others if asked', () => {
    const budget = new SoundBudget();
    const slot = slotOf('death.unit')!;
    fill(budget, 'death.unit');
    budget.release(slot);
    expect(budget.admits(slot)).toBe(true);
    const other = new SoundBudget();
    other.take(slot);
    expect(budget.admits(slot, other)).toBe(false);
  });
});

describe('SoundPlayer with the budget', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** A player with a stand-in audio context whose clock stands still unless moved. */
  function setup(tags: string[]) {
    const starts: number[] = [];
    vi.stubGlobal('AudioBuffer', class {});
    const param = () => ({ value: 0, linearRampToValueAtTime: () => {}, cancelScheduledValues: () => {}, setValueAtTime: () => {} });
    const node = () => ({ connect: () => {}, disconnect: () => {} });
    const sources: { onended?: () => void }[] = [];
    const ctx = {
      state: 'running',
      currentTime: 1,
      createBufferSource: () => {
        const source = { ...node(), playbackRate: param(), start: (at: number) => starts.push(at), stop: () => {}, onended: undefined };
        sources.push(source);
        return source;
      },
      createGain: () => ({ ...node(), gain: param() }),
      createStereoPanner: () => ({ ...node(), pan: param() }),
      createBiquadFilter: () => ({ ...node(), frequency: param() }),
    };
    const player = new SoundPlayer();
    const bank = new SoundBank({ sounds: [{ file: 'a.ogg', name: 'a', author: '', url: '', license: '', tags, volume: 1, pitchVariance: 0, loop: false }], tags: [] });
    const buffer = new (globalThis as unknown as { AudioBuffer: new () => { duration: number } }).AudioBuffer();
    buffer.duration = 1;
    Object.assign(player, { bank, ctx, master: node(), effects: node() });
    (player as unknown as { decoded: Map<string, unknown> }).decoded.set('a.ogg', buffer);
    return { player, starts, sources, voices: () => player.worldVoices()[0].real };
  }

  it('spreads world one-shots over the tick, and nothing else', () => {
    const { player, starts } = setup(['combat.shot', 'ui.click']);
    player.play('combat.shot');
    player.play('ui.click');
    player.play('combat.shot', { loop: true });
    expect(starts[0]).toBeGreaterThanOrEqual(1);
    expect(starts[0]).toBeLessThan(1.08);
    expect(starts.slice(1)).toEqual([0, 0]);
  });

  it('holds a voice until the sound ends or is stopped, even before it has begun', () => {
    const { player, sources, voices } = setup(['combat.shot']);
    const first = player.play('combat.shot')!;
    player.play('combat.shot');
    expect(voices()).toBe(2);
    first.stop(500);
    expect(first.ended).toBe(true);
    expect(voices()).toBe(1);
    sources[0].onended!(); // the browser telling us afterwards changes nothing
    sources[1].onended!();
    expect(voices()).toBe(0);
  });

  it('drops a sound over budget and says so', () => {
    const { player, voices } = setup(['combat.hit']);
    const outcomes: SoundOutcome[] = [];
    player.trace = (_tag, outcome) => outcomes.push(outcome);
    for (let i = 0; i < 6; i++) player.play('combat.hit');
    expect(voices()).toBe(5);
    expect(outcomes.filter((o) => o === 'played')).toHaveLength(5);
    expect(outcomes.filter((o) => o === 'budget')).toHaveLength(1);
  });

  it('pretends for tags with no sound only while traced, without using real voices', () => {
    const { player, starts } = setup(['ui.click']);
    player.play('combat.shot.gun');
    expect(player.worldVoices()[0].pretend).toBe(0);
    const outcomes: SoundOutcome[] = [];
    player.trace = (_tag, outcome) => outcomes.push(outcome);
    for (let i = 0; i < 9; i++) player.play('combat.shot.gun');
    expect(player.worldVoices()[0]).toMatchObject({ real: 0, pretend: 8 });
    expect(outcomes.filter((o) => o === 'budget')).toHaveLength(1);
    expect(starts).toEqual([]);
  });
});
