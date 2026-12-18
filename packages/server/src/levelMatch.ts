import {
  adoptAi,
  applyStarterLimits,
  BASE_ANCHOR,
  createLevelMatch,
  defineClassOnce,
  DRONE_PRESETS,
  MissionDirector,
  NEXT_END,
  type MissionCampaign,
  scheduleDropAt,
  setUpPlayer,
  STARTER_CLASSES,
  type AiPlayer,
  type Blueprint,
  type DropPlan,
  type LevelBuild,
  type LevelDoc,
  type LevelCondition,
  type LevelFaction,
  TICK_RATE,
} from '@wst/engine';

/*
 * What a campaign room needs from a level document beyond the world itself: which owner id each faction is, how the
 * human starts, which factions are run by the computer, and when the level is won or lost. `Match` calls into this
 * file so that its own code only has to say "this room plays a level".
 */

/** The human is always owner 1 (the first id a room hands out); the other factions follow in the order the level lists them. */
export const HUMAN_OWNER = 1;

/** A faction that fights the human: a computer opponent, or a scripted one (no AI, moved by the mission only). */
export interface LevelOpponent {
  readonly owner: number;
  readonly faction: LevelFaction;
}

export interface LevelRoom {
  readonly build: LevelBuild;
  readonly doc: LevelDoc;
  readonly human: LevelFaction;
  /** Every `bot` and `scripted` faction. Neutral factions are never opponents. */
  readonly opponents: readonly LevelOpponent[];
  /** Runs the level's triggers; `Match` steps it once per tick, after the world and before the changes are committed. */
  readonly director: MissionDirector;
  /** Handles of the placed objects the victory and defeat presets name (`destroy-named`), by name; only those that were built. */
  readonly named: ReadonlyMap<string, number>;
}

/** Slot to owner id: the player is owner 1, the others take 2, 3, ... in the order of the level's list (slot 0 stays the neutral owner 0). */
export function ownersOf(doc: LevelDoc): Map<number, number> {
  const owners = new Map<number, number>();
  let next = HUMAN_OWNER + 1;
  for (const f of doc.factions) {
    if (f.slot === 0) continue;
    owners.set(f.slot, f.kind === 'player' ? HUMAN_OWNER : next++);
  }
  return owners;
}

/** Builds the world of a level (nothing is stepped) and sorts its factions. */
export function buildLevelRoom(doc: LevelDoc, campaign?: MissionCampaign): LevelRoom {
  const build = createLevelMatch(doc, { owners: ownersOf(doc) });
  for (const p of build.problems) console.warn(`[campaign] ${doc.meta.name}: ${p}`);
  const human = doc.factions.find((f) => f.kind === 'player')!;
  const opponents = doc.factions.filter((f) => f.kind === 'bot' || f.kind === 'scripted').map((faction) => ({ owner: build.owners.get(faction.slot)!, faction }));
  const director = new MissionDirector(doc, build, { campaign });
  for (const p of director.problems) console.warn(`[campaign] ${doc.meta.name}: mission: ${p}`);
  const named = new Map<string, number>();
  for (const c of [doc.victory, doc.defeat]) {
    if (c.type !== 'destroy-named') continue;
    for (const n of c.names) {
      const e = build.named.get(n);
      if (e !== undefined) named.set(n, build.sim.world.handle(e));
    }
  }
  return { build, doc, human, opponents, director, named };
}

/**
 * How the mission ends the match, if it has: `win()` and `lose()` end it whatever the victory preset says. The
 * winners are the human, or (for a loss) the opposition. Returns undefined while the mission has not ended.
 */
export function missionResult(room: LevelRoom): { winners: number[] } | undefined {
  const { outcome } = room.director;
  if (outcome === 'won') return { winners: [HUMAN_OWNER] };
  if (outcome === 'lost') return { winners: room.opponents.map((o) => o.owner) };
  return undefined;
}

/**
 * Where the campaign goes after the human wins this level: the level id the script chose with `next(...)` (when it is one of
 * the campaign's other levels), else the next id in the campaign's order. `NEXT_END` ('') means the campaign is finished
 * (`next(END)`, or the last level in the order). Undefined outside a campaign.
 */
export function successorOf(room: LevelRoom): string | undefined {
  const c = room.director.campaign;
  if (!c) return undefined;
  const chosen = room.director.successor;
  if (chosen === NEXT_END || (chosen !== undefined && chosen !== c.level && c.levels.includes(chosen))) return chosen;
  return c.levels[c.levels.indexOf(c.level) + 1] ?? NEXT_END;
}

/** A level whose victory preset is `script` ends only by the mission's `win()` and `lose()`: the elimination rule does not apply. */
export const endsByScript = (room: LevelRoom): boolean => room.doc.victory.type === 'script';

/** The classes an owner has (for telling clients their shapes, and the owner their programs). */
const classesOf = (room: LevelRoom, owner: number): Blueprint[] => room.build.sim.blueprints.ownedBy(owner).filter((b) => !b.retired);

/**
 * Starts the human as the level says: `drop` schedules the pod (the plan is returned for the client), `base` builds the
 * starter base, `none` leaves what is placed. Either way the starter classes exist afterwards, once.
 */
export function setUpHuman(room: LevelRoom): { classes: Blueprint[]; plan?: DropPlan } {
  const { sim } = room.build;
  const { start, matter } = room.human;
  // The level's starter limit retires (and bars) the starter classes it does not list; they are still announced, as retired.
  const withLimits = (classes: Blueprint[]): Blueprint[] => [...new Set([...classes, ...applyStarterLimits(sim, room.doc, HUMAN_OWNER)])];
  if (start.type === 'drop') {
    const { plan } = scheduleDropAt(sim, HUMAN_OWNER, start.x, start.y);
    return { classes: withLimits(classesOf(room, HUMAN_OWNER)), plan };
  }
  if (start.type === 'base') {
    setUpPlayer(sim, HUMAN_OWNER, { flipX: false, flipY: false, offsetX: start.x - BASE_ANCHOR.x, offsetY: start.y - BASE_ANCHOR.y }, matter);
  } else {
    for (const c of [...STARTER_CLASSES, ...DRONE_PRESETS]) defineClassOnce(sim, HUMAN_OWNER, c);
  }
  return { classes: withLimits(classesOf(room, HUMAN_OWNER)) };
}

/** Where an enemy of `of` is thought to be before anyone has seen it: the start tile it was given, else the middle of what it has placed. */
export function enemyPoints(room: LevelRoom, of: LevelFaction): { x: number; y: number }[] {
  const { doc, build } = room;
  const points: { x: number; y: number }[] = [];
  for (const f of doc.factions) {
    if (f.slot === of.slot || f.kind === 'neutral' || (f.team > 0 && f.team === of.team)) continue;
    if (f.start.type !== 'none') {
      points.push({ x: f.start.x, y: f.start.y });
      continue;
    }
    const mine = doc.objects.filter((o) => o.type === 'unit' && o.owner === f.slot);
    if (!mine.length) continue;
    const sum = mine.reduce((s, o) => ({ x: s.x + (o as { x: number }).x, y: s.y + (o as { y: number }).y }), { x: 0, y: 0 });
    points.push({ x: Math.round(sum.x / mine.length), y: Math.round(sum.y / mine.length) });
  }
  if (!points.length) points.push({ x: Math.floor(build.sim.config.width / 2), y: Math.floor(build.sim.config.height / 2) });
  return points;
}

/** The middle of a faction's placed objects, or its start tile, or the middle of the map: where its AI considers home. */
function homeOf(room: LevelRoom, f: LevelFaction): { x: number; y: number } {
  if (f.bot?.home) return f.bot.home;
  if (f.start.type !== 'none') return { x: f.start.x, y: f.start.y };
  const mine = room.doc.objects.filter((o) => o.type === 'unit' && o.owner === f.slot);
  if (mine.length) {
    const sum = mine.reduce((s, o) => ({ x: s.x + (o as { x: number }).x, y: s.y + (o as { y: number }).y }), { x: 0, y: 0 });
    return { x: Math.round(sum.x / mine.length), y: Math.round(sum.y / mine.length) };
  }
  return { x: Math.floor(room.build.sim.config.width / 2), y: Math.floor(room.build.sim.config.height / 2) };
}

/** An AI for a `bot` faction, created after everything is placed (it adopts what its owner has). */
export function setUpOpponent(room: LevelRoom, opponent: LevelOpponent): { bot: AiPlayer; classes: Blueprint[] } {
  const f = opponent.faction;
  return adoptAi(room.build.sim, opponent.owner, { home: homeOf(room, f), enemies: enemyPoints(room, f) }, f.bot?.pace ?? 1, f.bot?.skill);
}

/** What the scoreboard knows of a side. */
export interface LevelSide {
  readonly id: number;
  /** Has owned a unit or building at some point (so a side still being set up is not counted out). */
  readonly hadForces: boolean;
  readonly eliminated: boolean;
}

/** Is every object that `c` names (and that was built) gone? False when it names none that exist. */
function namedGone(room: LevelRoom, c: Extract<LevelCondition, { type: 'destroy-named' }>): boolean {
  let any = false;
  for (const n of c.names) {
    const h = room.named.get(n);
    if (h === undefined) continue;
    any = true;
    if (room.build.sim.world.resolve(h) >= 0) return false;
  }
  return any;
}

/** Does a mobile unit of an owner that `pick` accepts stand in the region? A scan of the units, run a few times a second. */
function regionHas(room: LevelRoom, name: string, pick: (owner: number) => boolean): boolean {
  const r = room.doc.regions.find((q) => q.name === name);
  if (!r) return false;
  const sim = room.build.sim;
  const { dense } = sim.unit;
  for (let i = 0; i < dense.length; i++) {
    const e = dense[i];
    if (!pick(sim.unit.f.owner[e]) || sim.isSite(e) || sim.stats(e).structure) continue;
    const tx = sim.tileX(sim.pos.f.x[e]);
    const ty = sim.tileY(sim.pos.f.y[e]);
    if (tx >= r.x && ty >= r.y && tx < r.x + r.w && ty < r.y + r.h) return true;
  }
  return false;
}

/** When each `reach-region` rule with a `hold` first saw its region held without a break (-1: not held now), by room. */
const reachSince = new WeakMap<LevelRoom, Record<'victory' | 'defeat', number>>();

/** `regionHas`, and for a rule with `hold` seconds, held for that long without a break (checked on the scoreboard's beat). */
function reachMet(room: LevelRoom, key: 'victory' | 'defeat', c: Extract<LevelCondition, { type: 'reach-region' }>, pick: (owner: number) => boolean): boolean {
  const here = regionHas(room, c.region, pick);
  const hold = (c.hold ?? 0) * TICK_RATE;
  if (hold <= 0) return here;
  let since = reachSince.get(room);
  if (!since) reachSince.set(room, (since = { victory: -1, defeat: -1 }));
  if (!here) {
    since[key] = -1;
    return false;
  }
  const tick = room.build.sim.tick;
  if (since[key] < 0) since[key] = tick;
  return tick - since[key] >= hold;
}

/**
 * The level's own victory and defeat presets (`victory`, `defeat`), checked on the scoreboard's beat. A loss is checked
 * first, so a level that is lost and won on the same beat is lost.
 *
 * | preset | victory | defeat |
 * |---|---|---|
 * | `eliminate` | every opposing faction that had forces has none left | the human has none left |
 * | `survive` | the human is still in the match after `seconds` | `seconds` pass (a time limit) |
 * | `destroy-named` | every named object is gone | every named object is gone (something to protect) |
 * | `reach-region` | a mobile unit of the human is in the region (with `hold`: for that many seconds without a break) | a mobile unit of an opposing faction is (likewise) |
 * | `script` | only `win()` | only `lose()` |
 *
 * Nothing happens until the human has had forces. The elimination loss does not apply when the victory preset is
 * `script` (the mission alone ends such a level), and the other presets decide as above whatever the other one is.
 * The opposing factions are the `bot` and `scripted` ones that are not allied with the human. Winners are the human,
 * or, for a loss, the opposition (those still standing when the human was eliminated).
 */
export function levelOutcome(room: LevelRoom, sides: readonly LevelSide[], allied: (a: number, b: number) => boolean): { winners: number[] } | undefined {
  const byId = new Map(sides.map((s) => [s.id, s]));
  const human = byId.get(HUMAN_OWNER);
  if (!human?.hadForces) return undefined;
  const { victory, defeat } = room.doc;
  const sim = room.build.sim;
  const hostile = room.opponents.filter((o) => !allied(HUMAN_OWNER, o.owner));
  const enemies = hostile.flatMap((o) => (byId.get(o.owner)?.hadForces ? [byId.get(o.owner)!] : []));
  const opposition = (): number[] => {
    const standing = enemies.filter((e) => !e.eliminated);
    return (standing.length ? standing : enemies.length ? enemies : hostile.map((o) => ({ id: o.owner }))).map((e) => e.id);
  };
  const seconds = (c: LevelCondition): number => (c.type === 'survive' ? c.seconds * TICK_RATE : Infinity);
  const isHostile = (owner: number): boolean => hostile.some((o) => o.owner === owner);

  // Defeat.
  switch (defeat.type) {
    case 'eliminate':
      // As the level was always played: needs an opponent that has had forces to lose to.
      if (victory.type !== 'script' && human.eliminated && (victory.type !== 'eliminate' || enemies.length)) return { winners: opposition() };
      break;
    case 'survive':
      if (sim.tick >= seconds(defeat)) return { winners: opposition() };
      break;
    case 'destroy-named':
      if (namedGone(room, defeat)) return { winners: opposition() };
      break;
    case 'reach-region':
      if (reachMet(room, 'defeat', defeat, isHostile)) return { winners: opposition() };
      break;
    default:
      break;
  }
  if (human.eliminated) return undefined;

  // Victory.
  switch (victory.type) {
    case 'eliminate':
      return enemies.length && enemies.every((e) => e.eliminated) ? { winners: [HUMAN_OWNER] } : undefined;
    case 'survive':
      return sim.tick >= seconds(victory) ? { winners: [HUMAN_OWNER] } : undefined;
    case 'destroy-named':
      return namedGone(room, victory) ? { winners: [HUMAN_OWNER] } : undefined;
    case 'reach-region':
      return reachMet(room, 'victory', victory, (o) => o === HUMAN_OWNER) ? { winners: [HUMAN_OWNER] } : undefined;
    default:
      return undefined;
  }
}
