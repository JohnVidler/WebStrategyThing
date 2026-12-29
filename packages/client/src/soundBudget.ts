/**
 * Voice limits across tags, so a big battle stays readable instead of becoming a wall of noise. Only "world" one-shots
 * (combat, death, unit and building sounds) are counted; alerts, interface, voices, music beds and the like are exempt.
 * Each group has a cap, and all of them together another. A sound is admitted only while its group and the total are
 * under its priority's share of the cap, so as things get busy the low priority ones drop first. A sound already playing
 * is never cut off. Pure bookkeeping: the player says when a voice starts and ends.
 */

export const GROUP_NAMES = ['combat', 'death', 'unit+building'] as const;
export const GROUP_CAPS: readonly number[] = [10, 6, 6];
export const WORLD_CAP = 20;

/** The share of a cap each priority may fill up to. */
export const SHARE_LOW = 0.5;
export const SHARE_NORMAL = 0.8;
export const SHARE_HIGH = 1;

/** A world tag's place in the budget: its group (an index into `GROUP_NAMES`) and its priority's share. */
export interface Slot {
  readonly group: number;
  readonly share: number;
}

const GROUPS: ReadonlyMap<string, number> = new Map([['combat', 0], ['death', 1], ['unit', 2], ['building', 2]]);

/** These and anything below them in the tag tree; the longest listed start of a tag wins. */
const PRIORITIES: ReadonlyMap<string, number> = new Map([
  ...[
    'combat.ricochet', 'combat.miss', 'combat.hit', 'combat.hit_building', 'combat.module_break',
    'building.construction_loop', 'building.charge_pad', 'unit.stop', 'unit.harvest', 'unit.deposit', 'unit.charge',
  ].map((t) => [t, SHARE_LOW] as const),
  ...[
    'death', 'combat.shot.rail', 'combat.shot.missile', 'combat.shot.lob', 'combat.shot.cannon',
    'combat.shell_burst', 'combat.tesla', 'combat.shield_burst', 'combat.damage_critical',
  ].map((t) => [t, SHARE_HIGH] as const),
  ...['death.own', 'death.enemy'].map((t) => [t, SHARE_NORMAL] as const),
]);

/** Tags are few and fixed, so each is worked out once. */
const slots = new Map<string, Slot | null>();

function workOut(tag: string): Slot | null {
  const dot = tag.indexOf('.');
  const group = GROUPS.get(dot < 0 ? tag : tag.slice(0, dot));
  // The engine loops run as long as something moves: not one-shots.
  if (group === undefined || tag.startsWith('unit.move_loop')) return null;
  for (let t = tag; ; t = t.slice(0, t.lastIndexOf('.'))) {
    const share = PRIORITIES.get(t);
    if (share !== undefined) return { group, share };
    if (!t.includes('.')) return { group, share: SHARE_NORMAL };
  }
}

/** Where a tag counts, or undefined if it is exempt. */
export function slotOf(tag: string): Slot | undefined {
  let slot = slots.get(tag);
  if (slot === undefined) slots.set(tag, (slot = workOut(tag)));
  return slot ?? undefined;
}

export class SoundBudget {
  private readonly counts = GROUP_CAPS.map(() => 0);
  private all = 0;

  /** Voices now held in a group. */
  count(group: number): number {
    return this.counts[group];
  }

  get total(): number {
    return this.all;
  }

  /** Whether there is room for one more. `others` are voices to count as well as these (the dev tools' pretend ones). */
  admits(slot: Slot, others?: SoundBudget): boolean {
    const inGroup = this.counts[slot.group] + (others ? others.counts[slot.group] : 0);
    const inAll = this.all + (others ? others.all : 0);
    return inGroup < GROUP_CAPS[slot.group] * slot.share && inAll < WORLD_CAP * slot.share;
  }

  take(slot: Slot): void {
    this.counts[slot.group]++;
    this.all++;
  }

  release(slot: Slot): void {
    this.counts[slot.group]--;
    this.all--;
  }
}
