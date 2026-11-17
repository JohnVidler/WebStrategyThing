import { readFileSync } from 'node:fs';
import { parseLevel, type LevelDoc } from '@wst/engine';
import { buildLevelRoom, HUMAN_OWNER, levelOutcome, setUpHuman, setUpOpponent, type LevelRoom, type LevelSide } from '../src/levelMatch';

/*
 * A headless play of a Storyline level from its real file, as `Match.tick` would run it without the network: the AI of each
 * `bot` faction, the world (unless a scene holds it), the mission director, then commit. The storyline campaign's level ids
 * are given to the director so `next(L_...)` compiles and the successor can be read back.
 */

export const STORY_LEVELS = ['01-landfall', '01a-dead-relay', '02-the-long-ridge', '03-the-citadel', '03a-the-quiet-gate'] as const;

export const storyFile = (id: string): unknown => JSON.parse(readFileSync(new URL(`../../../campaigns/storyline/maps/${id}.json`, import.meta.url), 'utf8'));

export function playStory(id: string, options: { ai?: boolean } = {}) {
  const parsed = parseLevel(storyFile(id));
  if (!parsed.doc) throw new Error(parsed.errors.join('; '));
  const doc: LevelDoc = parsed.doc;
  const room: LevelRoom = buildLevelRoom(doc, { level: id, levels: [...STORY_LEVELS] });
  setUpHuman(room);
  const bots = [] as { step(): void; active: boolean }[];
  for (const o of room.opponents) {
    if (o.faction.kind !== 'bot' || options.ai === false) continue;
    const set = setUpOpponent(room, o);
    room.director.registerAi(o.faction.slot, set.bot);
    bots.push(set.bot);
  }
  const { sim } = room.build;
  const d = room.director;
  const run = (n: number): void => {
    for (let i = 0; i < n; i++) {
      if (!d.scenePaused) {
        for (const b of bots) b.step();
        sim.step();
      }
      d.step();
      sim.commit();
    }
  };
  const states = (): string => d.objectives.map((o) => `${o.key}:${o.state}`).join(' ');
  const owned = (owner: number): number[] => sim.unit.dense.filter((e) => sim.unit.f.owner[e] === owner);
  /** The units and buildings of `owner` whose class is called `name`. */
  const ofClass = (owner: number, name: string): number[] => {
    const bp = sim.blueprints.find(owner, name);
    return bp ? owned(owner).filter((e) => sim.unit.f.blueprint[e] === bp.id) : [];
  };
  const world = (): string => sim.unit.dense.map((e) => `${e}:${sim.unit.f.owner[e]}:${Math.round(sim.pos.f.x[e])},${Math.round(sim.pos.f.y[e])}:${sim.health.f.hp[e]}`).join('|');
  /** Every unit of `owner` the scoreboard would count, for the level presets. */
  const sides = (): LevelSide[] => [...new Set(sim.unit.dense.map((e) => sim.unit.f.owner[e]))].map((o) => ({ id: o, hadForces: true, eliminated: false })).concat(
    room.opponents.map((o) => o.owner).concat(HUMAN_OWNER).filter((o) => !sim.unit.dense.some((e) => sim.unit.f.owner[e] === o)).map((o) => ({ id: o, hadForces: true, eliminated: true })),
  );
  const outcome = (): { winners: number[] } | undefined => levelOutcome(room, sides(), (a, b) => sim.allied(a, b));
  const runUntil = (done: () => boolean, max: number): void => {
    for (let i = 0; i < max && !done(); i++) run(1);
  };
  return { doc, room, sim, d, run, runUntil, states, owned, ofClass, world, outcome, bots };
}

export type Story = ReturnType<typeof playStory>;
