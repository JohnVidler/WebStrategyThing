/**
 * How well a computer opponent plays. A level changes how fast it thinks, how big an economy and
 * army it builds and how soon, how often and how hard it attacks; the rules it plays by are the same
 * at every level. `ai.ts` reads these numbers; level 4 (Hard) is the AI exactly as it was before
 * levels existed. Below Hard the army is capped, so a slow level does not just save up one huge attack.
 */
export interface BotSkill {
  readonly name: string;
  /** Multiplies the time before the first attack and the army needed to launch each wave (more is slower and gentler). */
  readonly pace: number;
  /** Ticks between decisions (10 ticks = 1 second). */
  readonly thinkTicks: number;
  /** Resource fields it will claim beyond its home field. */
  readonly maxExpansions: number;
  /** Units each factory keeps queued. */
  readonly queueDepth: number;
  /** Construction sites it may have open at once, before one more per two builders. */
  readonly maxSites: number;
  /** Multiplies when each unit type joins its rotation (more is a later, simpler army). */
  readonly techDelay: number;
  /** Multiplies how many harvesters it wants. */
  readonly economy: number;
  /** Matter worth of fighters (alive and queued) above which it trains no more. */
  readonly armyCap: number;
  /** Matter worth of fighters one attack is made of, at most; the rest stay behind. */
  readonly waveCap: number;
  /** Ticks after an attack leaves before the next one may. */
  readonly waveRest: number;
  readonly maxTurrets: number;
  readonly maxFactories: number;
  /** Ticks between sending small parties after the enemy's harvesters (0: never). */
  readonly raidEvery: number;
}

export const BOT_SKILLS: readonly BotSkill[] = [
  { name: 'Patsy', pace: 3, thinkTicks: 40, maxExpansions: 0, queueDepth: 1, maxSites: 1, techDelay: 2.5, economy: 0.5, armyCap: 900, waveCap: 500, waveRest: 2400, maxTurrets: 2, maxFactories: 1, raidEvery: 0 },
  { name: 'Beginner', pace: 2, thinkTicks: 25, maxExpansions: 1, queueDepth: 1, maxSites: 2, techDelay: 1.8, economy: 0.7, armyCap: 1800, waveCap: 1000, waveRest: 1800, maxTurrets: 3, maxFactories: 1, raidEvery: 0 },
  { name: 'Normal', pace: 1.5, thinkTicks: 15, maxExpansions: 2, queueDepth: 2, maxSites: 2, techDelay: 1.3, economy: 0.85, armyCap: 2800, waveCap: 1600, waveRest: 1500, maxTurrets: 5, maxFactories: 2, raidEvery: 0 },
  { name: 'Experienced', pace: 1.2, thinkTicks: 12, maxExpansions: 3, queueDepth: 2, maxSites: 3, techDelay: 1.1, economy: 1, armyCap: 7000, waveCap: 4500, waveRest: 600, maxTurrets: 6, maxFactories: 3, raidEvery: 0 },
  { name: 'Hard', pace: 1, thinkTicks: 10, maxExpansions: 3, queueDepth: 2, maxSites: 3, techDelay: 1, economy: 1, armyCap: Infinity, waveCap: Infinity, waveRest: 0, maxTurrets: 8, maxFactories: 4, raidEvery: 0 },
  { name: 'Insane', pace: 0.75, thinkTicks: 5, maxExpansions: 4, queueDepth: 3, maxSites: 4, techDelay: 0.7, economy: 1.25, armyCap: Infinity, waveCap: Infinity, waveRest: 0, maxTurrets: 8, maxFactories: 4, raidEvery: 900 },
];

/** What a bot added in the waiting room starts at: Normal. */
export const DEFAULT_BOT_LEVEL = 2;
/** The AI as it played before levels: Surrounded, Co-op and Single Player bots use this. */
export const HARD_BOT_LEVEL = 4;

/** Reads an untrusted level number; anything that is not a whole level falls back to `fallback`. */
export function parseBotLevel(value: unknown, fallback = DEFAULT_BOT_LEVEL): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < BOT_SKILLS.length ? value : fallback;
}
