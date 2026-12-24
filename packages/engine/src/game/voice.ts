/**
 * Unit voice lines: what a unit says when it is given an order, finishes one, is hit or dies.
 *
 * The lines are only ever asked for by unit programs (`voice(VOICE_ORDER_MOVE)`), so a custom behaviour can speak
 * too. The engine decides whether the line really plays (a chance, a per-unit and per-player cooldown, and for an
 * order a single speaker chosen at random from the group that was given it) and tells the unit's owner's client,
 * which plays the sound tagged `VOICE_LINE_TAGS[line]` (see the `voice.*` entries of the sound manifest). Nothing
 * here touches the match's random stream: the dice come from a stream of their own.
 */
import { Rng } from '../util/rng';
import { TILE } from './parts';
import { TaskFlag } from './tasks';

/** What can be said. The values are the numbers scripts use (`VOICE_*`) and the order of `VOICE_LINE_TAGS`: only ever append. */
export const VoiceLine = {
  OrderMove: 1,
  OrderAttack: 2,
  OrderStop: 3,
  OrderHarvest: 4,
  OrderDock: 5,
  OrderCharge: 6,
  OrderBuild: 7,
  OrderSupply: 8,
  OrderRepair: 9,
  /** Took a hit. */
  Hit: 10,
  /** Took a hit and is down to its last quarter of health. */
  BadlyHurt: 11,
  Death: 12,
  DoneMove: 13,
  DoneAttack: 14,
  DoneHarvest: 15,
  DoneDock: 16,
  DoneCharge: 17,
  DoneBuild: 18,
  DoneSupply: 19,
  DoneRepair: 20,
  /** The player selected the unit. */
  Select: 21,
  /** The player keeps selecting the same unit. */
  SelectSpam: 22,
  /** The unit has just come out of the factory. */
  Spawn: 23,
  /** Out of energy. */
  Flat: 24,
  /** Getting low on energy. */
  LowEnergy: 25,
  /** Supplied after going flat. */
  Revived: 26,
  /** An order the unit cannot carry out. */
  OrderInvalid: 27,
  /** A harvester that is full and has nowhere to put it. */
  CargoFull: 28,
  /** Out of ammunition. */
  NoAmmo: 29,
  /** First sight of an enemy. */
  EnemySpotted: 30,
  /** Idle for a long time. */
  Idle: 31,
  /** The unit destroyed something. */
  Kill: 32,
} as const;

/**
 * Who says a line. The speaker is part of the sound tag (`voice.<speaker>.<line>`, see `voiceTag`), so the client plays
 * the unit's own voice and needs no class knowledge. A unit's script picks its speaker (`VOICE_MARINE` ...); 0 is
 * the default speaker. Append only: a speaker's number is what scripts and cues carry.
 */
export const VoiceSpeaker = {
  Default: 0,
  Marine: 1,
  Veteran: 2,
  Scout: 3,
  Operator: 4,
  Machine: 5,
  Drone: 6,
} as const;

/** Speaker names by number (index 0 is the default speaker's name): the profile names of `tools/voice/voices.yaml`. */
export const VOICE_SPEAKER_NAMES: readonly string[] = ['marine', 'marine', 'veteran', 'scout', 'operator', 'machine', 'drone'];

/** The script constants of the speakers, by number minus one (`VOICE_MARINE` ...): what the speaker block writes into a program. */
export const VOICE_SPEAKER_CONSTS: readonly string[] = VOICE_SPEAKER_NAMES.slice(1).map((n) => `VOICE_${n.toUpperCase()}`);

/** The speaker number for a value from a script or a message: anything unknown is the default speaker (1), so a crafted value never names a speaker that is not there. */
export const voiceSpeaker = (n: number): number => (Number.isInteger(n) && n >= 1 && n < VOICE_SPEAKER_NAMES.length ? n : VoiceSpeaker.Marine);

/** The sound tag a speaker's line plays: `voice.<speaker>.<line>` (for example `voice.marine.order.move`). '' for a line that does not exist. */
export const voiceTag = (speaker: number, line: number): string => {
  const base = VOICE_LINE_TAGS[line];
  return base ? `voice.${VOICE_SPEAKER_NAMES[voiceSpeaker(speaker)]}.${base.slice('voice.'.length)}` : '';
};

/** The sound tag of each line, by line number (index 0 is unused). The client plays these; the manifest lists them. */
export const VOICE_LINE_TAGS: readonly string[] = [
  '',
  'voice.order.move',
  'voice.order.attack',
  'voice.order.stop',
  'voice.order.harvest',
  'voice.order.dock',
  'voice.order.charge',
  'voice.order.build',
  'voice.order.supply',
  'voice.order.repair',
  'voice.hit',
  'voice.badly_hurt',
  'voice.death',
  'voice.done.move',
  'voice.done.attack',
  'voice.done.harvest',
  'voice.done.dock',
  'voice.done.charge',
  'voice.done.build',
  'voice.done.supply',
  'voice.done.repair',
  'voice.select',
  'voice.select_spam',
  'voice.spawn',
  'voice.flat',
  'voice.low_energy',
  'voice.revived',
  'voice.order_invalid',
  'voice.cargo_full',
  'voice.no_ammo',
  'voice.enemy_spotted',
  'voice.idle',
  'voice.kill',
];

/**
 * How often a line plays when it comes up: the playback mode a program passes to `voice()`. `Default` (0, what a
 * call that leaves it out gets) means the line's own usual mode (`LINE_RULES`).
 */
export const VoiceChance = {
  Default: 0,
  Always: 1,
  Frequently: 2,
  Often: 3,
  Sometimes: 4,
  Occasionally: 5,
  Rarely: 6,
  Never: 7,
} as const;

/** Names of the modes, by value (what the block settings and the docs show). */
export const VOICE_CHANCE_NAMES: readonly string[] = ['VOICE_DEFAULT', 'VOICE_ALWAYS', 'VOICE_FREQUENTLY', 'VOICE_OFTEN', 'VOICE_SOMETIMES', 'VOICE_OCCASIONALLY', 'VOICE_RARELY', 'VOICE_NEVER'];

/** The chance of each mode, in percent, by value. This is the table to tune. */
export const VOICE_CHANCE_PERCENT: readonly number[] = [0, 100, 75, 50, 30, 15, 5, 0];

/** Who may speak when several units are asked at once. `Auto` (0) is the line's own usual scope. */
export const VoiceScope = {
  Auto: 0,
  /** This unit rolls the chance on its own. */
  Self: 1,
  /** The units the player gave the same order to: one of them, picked at random, answers for all (the chance is rolled once for the group). */
  Group: 2,
} as const;

/** What kind of line it is, for the cooldowns. */
const Kind = { Order: 0, Done: 1, Combat: 2, Death: 3, Chatter: 4 } as const;

/** Where the per-line cooldowns of the chatter lines start in `unitReady` (below it: one per kind). */
const CHATTER_SLOT = 8;

interface LineRules {
  readonly kind: number;
  readonly chance: number;
  readonly scope: number;
  /** The unit's current order must be one the player gave. */
  readonly playerOrder: boolean;
  /** …and the last one the unit has (a sequence of waypoints only speaks at the end). */
  readonly lastOrder: boolean;
  /** Ticks the same unit stays quiet after a line of this kind. */
  readonly unitCooldown: number;
}

const ORDER: LineRules = { kind: Kind.Order, chance: VoiceChance.Always, scope: VoiceScope.Group, playerOrder: true, lastOrder: false, unitCooldown: 0 };
const DONE: LineRules = { kind: Kind.Done, chance: VoiceChance.Frequently, scope: VoiceScope.Self, playerOrder: true, lastOrder: true, unitCooldown: 20 };

/** The usual rules of each line, by line number. A program can override the chance and the scope per call. */
const LINE_RULES: readonly (LineRules | undefined)[] = [];
{
  const rules = LINE_RULES as (LineRules | undefined)[];
  for (const l of [VoiceLine.OrderMove, VoiceLine.OrderAttack, VoiceLine.OrderStop, VoiceLine.OrderHarvest, VoiceLine.OrderDock, VoiceLine.OrderCharge, VoiceLine.OrderBuild, VoiceLine.OrderSupply, VoiceLine.OrderRepair]) rules[l] = ORDER;
  for (const l of [VoiceLine.DoneMove, VoiceLine.DoneAttack, VoiceLine.DoneHarvest, VoiceLine.DoneDock, VoiceLine.DoneCharge, VoiceLine.DoneBuild, VoiceLine.DoneSupply, VoiceLine.DoneRepair]) rules[l] = DONE;
  rules[VoiceLine.Hit] = { kind: Kind.Combat, chance: VoiceChance.Rarely, scope: VoiceScope.Self, playerOrder: false, lastOrder: false, unitCooldown: 80 };
  rules[VoiceLine.BadlyHurt] = { kind: Kind.Combat, chance: VoiceChance.Occasionally, scope: VoiceScope.Self, playerOrder: false, lastOrder: false, unitCooldown: 150 };
  rules[VoiceLine.Death] = { kind: Kind.Death, chance: VoiceChance.Sometimes, scope: VoiceScope.Self, playerOrder: false, lastOrder: false, unitCooldown: 0 };
  const chatter = (chance: number, unitCooldown: number): LineRules => ({ kind: Kind.Chatter, chance, scope: VoiceScope.Self, playerOrder: false, lastOrder: false, unitCooldown });
  rules[VoiceLine.Select] = chatter(VoiceChance.Often, 15);
  rules[VoiceLine.SelectSpam] = chatter(VoiceChance.Always, 8);
  rules[VoiceLine.Spawn] = chatter(VoiceChance.Often, 0);
  rules[VoiceLine.Flat] = chatter(VoiceChance.Frequently, 100);
  rules[VoiceLine.LowEnergy] = chatter(VoiceChance.Often, 200);
  rules[VoiceLine.Revived] = chatter(VoiceChance.Frequently, 50);
  rules[VoiceLine.OrderInvalid] = chatter(VoiceChance.Frequently, 20);
  rules[VoiceLine.CargoFull] = chatter(VoiceChance.Occasionally, 200);
  rules[VoiceLine.NoAmmo] = chatter(VoiceChance.Often, 200);
  rules[VoiceLine.EnemySpotted] = chatter(VoiceChance.Occasionally, 300);
  rules[VoiceLine.Idle] = chatter(VoiceChance.Occasionally, 600);
  rules[VoiceLine.Kill] = chatter(VoiceChance.Occasionally, 100);
}

/** Ticks a player stays quiet after a line of each kind (by `Kind`), whichever unit said it: keeps a big fight from becoming noise. */
const OWNER_COOLDOWN: readonly number[] = [0, 5, 12, 5, 6];
/** The most lines one player can have in one tick. */
export const MAX_VOICES_PER_OWNER_TICK = 3;
/** How long after the order was given the group's answer still counts (ticks): later is a queued order coming up, which stays quiet. */
const GROUP_TTL_TICKS = 20;
/** Where the group number sits in a task's flags (the bits below are `TaskFlag`). */
const GROUP_SHIFT = 8;
const GROUP_MASK = 0xffff;

/** A line a unit said, for its owner's client. `x`, `y` are tiles. */
export interface VoiceCue {
  readonly owner: number;
  /** The unit's entity index. */
  readonly unit: number;
  readonly line: number;
  /** Who said it (`VoiceSpeaker`): the client plays `voiceTag(speaker, line)`. */
  readonly speaker: number;
  readonly x: number;
  readonly y: number;
}

/** The units the player gave one order to, and which of them answers. */
interface Group {
  readonly tick: number;
  readonly members: number[];
  /** -2: not decided yet; -1: nobody speaks (the chance failed). */
  speaker: number;
}

/** What `VoiceBox.say` needs to know about the unit speaking; the caller fills in `VoiceBox.who` (one object, reused) before each call. */
export interface VoiceUnit {
  tick: number;
  owner: number;
  /** Entity index and position in tiles of the unit speaking. */
  e: number;
  x: number;
  y: number;
  /** The unit's speaker (`VoiceSpeaker`; 0 until its script picks one). */
  speaker: number;
  /** Orders the unit holds, and the flags of the one it is working on (0 if none). */
  orders: number;
  frontFlags: number;
}

export class VoiceBox {
  /** Lines that play this tick; the server sends each to its owner and `clear()` empties it. */
  readonly cues: VoiceCue[] = [];
  /** Filled in by the caller before `say`. */
  readonly who: VoiceUnit = { tick: 0, owner: 0, e: 0, x: 0, y: 0, speaker: 0, orders: 0, frontFlags: 0 };
  private readonly rng: Rng;
  /** Per kind (and, for a chatter line, per line: see `CHATTER_SLOT`), the tick before which each unit (by entity index) may not speak again. */
  private readonly unitReady: number[][] = Array.from({ length: CHATTER_SLOT + 64 }, () => []);
  /** Per kind, the tick before which each player may not have another line. */
  private readonly ownerReady: number[][] = [[], [], [], [], []];
  private readonly groups = new Map<number, Group>();
  private seq = 0;
  /** The group new player orders join, and the tick it was opened. */
  private open = 0;
  private openTick = -1;
  private perOwner = new Map<number, number>();

  /** `alive` says whether an entity index is still a living entity. */
  constructor(seed: number, private readonly alive: (e: number) => boolean) {
    this.rng = new Rng((seed ^ 0x766f6963) >>> 0);
  }

  /** Starts a new group: the player orders that follow (until the tick ends) are one command given to one selection. */
  beginGroup(tick: number): void {
    for (const [id, g] of this.groups) if (tick - g.tick > GROUP_TTL_TICKS) this.groups.delete(id);
    this.seq = (this.seq % GROUP_MASK) + 1;
    this.open = this.seq;
    this.openTick = tick;
    this.groups.set(this.open, { tick, members: [], speaker: -2 });
  }

  /** Closes the group: orders pushed after this belong to none. */
  endGroup(): void {
    this.open = 0;
  }

  /** The flag bits that tie a player order given now to the open group (0 if none is open). */
  groupBits(tick: number): number {
    return this.open !== 0 && this.openTick === tick ? this.open << GROUP_SHIFT : 0;
  }

  /** Records that unit `e` took an order carrying `flags` (it can now be picked to answer for its group). */
  join(e: number, flags: number): void {
    const g = this.groups.get(flags >> GROUP_SHIFT);
    if (g && g.members[g.members.length - 1] !== e) g.members.push(e);
  }

  /**
   * Asks for a line for the unit in `who`. Returns 1 if it plays (and queues the cue), else 0. `chance` and `scope`
   * are `VoiceChance` and `VoiceScope` values (0 for the line's own).
   */
  say(line: number, chance: number, scope: number): number {
    const u = this.who;
    const rules = LINE_RULES[line];
    if (!rules) return 0;
    const mode = chance > 0 && chance < VOICE_CHANCE_PERCENT.length ? chance : rules.chance;
    const percent = VOICE_CHANCE_PERCENT[mode];
    if (percent <= 0) return 0;
    if (rules.playerOrder && (u.orders === 0 || (u.frontFlags & TaskFlag.Player) === 0)) return 0;
    if (rules.lastOrder && u.orders > 1) return 0;
    const { tick, owner, e } = u;
    // A chatter line keeps its own cooldown (a unit that has just gone flat may still say it is back online a moment later).
    const ready = this.unitReady[rules.kind === Kind.Chatter ? CHATTER_SLOT + line : rules.kind];
    if (tick < (ready[e] ?? 0)) return 0;
    const ownerReady = this.ownerReady[rules.kind];
    if (tick < (ownerReady[owner] ?? 0)) return 0;
    if ((this.perOwner.get(owner) ?? 0) >= MAX_VOICES_PER_OWNER_TICK) return 0;

    const by = scope > 0 && scope <= VoiceScope.Group ? scope : rules.scope;
    if (by === VoiceScope.Group) {
      const g = this.groups.get(u.frontFlags >> GROUP_SHIFT);
      if (!g || tick - g.tick > GROUP_TTL_TICKS) return 0;
      if (g.speaker === -2) {
        // The first member to ask decides for everyone: roll once, then pick who answers.
        const live = g.members.filter(this.alive);
        g.speaker = live.length > 0 && this.roll(percent) ? live[this.rng.int(live.length)] : -1;
      }
      if (g.speaker !== e) return 0;
      g.speaker = -1; // the group has answered: a swapped job's order does not make it speak again
    } else if (!this.roll(percent)) return 0;

    ready[e] = tick + rules.unitCooldown;
    ownerReady[owner] = tick + OWNER_COOLDOWN[rules.kind];
    this.perOwner.set(owner, (this.perOwner.get(owner) ?? 0) + 1);
    this.cues.push({ owner, unit: e, line, speaker: voiceSpeaker(u.speaker), x: u.x, y: u.y });
    return 1;
  }

  /** Queues a line with no rules at all (developer tools). */
  force(owner: number, e: number, line: number, x: number, y: number, speaker = 0): boolean {
    if (!LINE_RULES[line]) return false;
    this.cues.push({ owner, unit: e, line, speaker: voiceSpeaker(speaker), x, y });
    return true;
  }

  /** Forgets this tick's cues (once they have been sent). */
  clear(): void {
    this.cues.length = 0;
    this.perOwner.clear();
  }

  private roll(percent: number): boolean {
    return percent >= 100 || this.rng.int(100) < percent;
  }
}

/** Constant names of the lines, by line number (index 0 unused): `VOICE_` and then this. */
const LINE_NAMES: readonly string[] = [
  '', 'ORDER_MOVE', 'ORDER_ATTACK', 'ORDER_STOP', 'ORDER_HARVEST', 'ORDER_DOCK', 'ORDER_CHARGE', 'ORDER_BUILD', 'ORDER_SUPPLY', 'ORDER_REPAIR',
  'HIT', 'BADLY_HURT', 'DEATH',
  'DONE_MOVE', 'DONE_ATTACK', 'DONE_HARVEST', 'DONE_DOCK', 'DONE_CHARGE', 'DONE_BUILD', 'DONE_SUPPLY', 'DONE_REPAIR',
  'SELECT', 'SELECT_SPAM', 'SPAWN', 'FLAT', 'LOW_ENERGY', 'REVIVED', 'ORDER_INVALID', 'CARGO_FULL', 'NO_AMMO', 'ENEMY_SPOTTED', 'IDLE', 'KILL',
];

const CHANCE_DOCS = [
  'the line\'s own usual chance (what a call that leaves the chance out gets)',
  'always plays',
  'plays three times in four',
  'plays about half the time',
  'plays about a third of the time',
  'plays now and then',
  'hardly ever plays',
  'never plays (switches the line off)',
];

/** Script constants of the voice calls: the lines, the playback modes and the scopes (for the API docs and the compiler). */
export const VOICE_CONSTANT_DOCS: readonly (readonly [string, number, string])[] = [
  ...LINE_NAMES.map((name, line) => [`VOICE_${name}`, line, `Voice line ${VOICE_LINE_TAGS[line]} (see voice)`] as const).slice(1),
  ...VOICE_CHANCE_NAMES.map((name, mode) => [name, mode, `Voice playback mode: ${CHANCE_DOCS[mode]} (${VOICE_CHANCE_PERCENT[mode]}%)`] as const),
  ...VOICE_SPEAKER_NAMES.map((name, id) => [`VOICE_${name.toUpperCase()}`, id, `Voice speaker: ${name}${id === 0 ? ' (the default speaker)' : ''}`] as const).slice(1),
  ['VOICE_AUTO', VoiceScope.Auto, 'Voice scope: the line\'s own usual scope'],
  ['VOICE_SELF', VoiceScope.Self, 'Voice scope: this unit rolls the chance on its own'],
  ['VOICE_GROUP', VoiceScope.Group, 'Voice scope: one unit picked at random from those given the same player order answers for all of them'],
];

/** Tile coordinates of a position in sub-tile units, to the half tile (all a cue needs). */
export const voiceTile = (v: number): number => Math.round((v / TILE) * 2) / 2;
