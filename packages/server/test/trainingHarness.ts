import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { parseLevel, TILE, type Cue, type LevelDoc } from '@wst/engine';
import { buildLevelRoom, HUMAN_OWNER, setUpHuman, setUpOpponent } from '../src/levelMatch';

/*
 * A headless play of a mission of the new tutorial (campaigns/training, built from scripts/tutorial/m<n>.mjs), as `Match.tick`
 * runs it without the network. `spoken` lists every line in the order the player hears or reads it, by its string key.
 */
const dir = new URL('../../../campaigns/training/', import.meta.url);
export const trainingLevels = (): string[] => (JSON.parse(readFileSync(new URL('campaign.json', dir), 'utf8')) as { maps: string[] }).maps;
export const trainingFiles = (): string[] => (existsSync(new URL('maps/', dir)) ? readdirSync(new URL('maps/', dir)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort() : []);
export const trainingFile = (id: string): unknown => JSON.parse(readFileSync(new URL(`maps/${id}.json`, dir), 'utf8'));

export interface Heard {
  tick: number;
  key: string;
  /** Went to the Comms panel only: it lost its turn. */
  silent: boolean;
  ticks: number;
}

export function playTraining(id: string, options: { ai?: boolean } = {}) {
  const parsed = parseLevel(trainingFile(id));
  if (!parsed.doc) throw new Error(parsed.errors.join('; '));
  const doc: LevelDoc = parsed.doc;
  const room = buildLevelRoom(doc, { level: id, levels: trainingLevels() });
  setUpHuman(room);
  const bots = [] as { step(): void }[];
  for (const o of room.opponents) {
    if (o.faction.kind !== 'bot' || options.ai === false) continue;
    const set = setUpOpponent(room, o);
    room.director.registerAi(o.faction.slot, set.bot);
    bots.push(set.bot);
  }
  const { sim } = room.build;
  const d = room.director;
  const keyOf = new Map(Object.entries(doc.strings).map(([k, s]) => [s.text, k]));
  const spoken: Heard[] = [];
  const hints: string[] = [];
  const cues: Cue[] = [];
  const run = (n: number): void => {
    for (let i = 0; i < n; i++) {
      if (!d.scenePaused) {
        for (const b of bots) b.step();
        sim.step();
      }
      d.step();
      for (const c of d.cues.splice(0)) {
        cues.push(c);
        if (c.kind === 'comms') spoken.push({ tick: sim.tick, key: keyOf.get(c.text) ?? c.text, silent: !!c.silent, ticks: c.ticks });
        else if (c.kind === 'hint') hints.push(keyOf.get(c.text) ?? c.text);
      }
      sim.commit();
    }
  };
  const runUntil = (done: () => boolean, max: number): boolean => {
    for (let i = 0; i < max && !done(); i++) run(1);
    return done();
  };
  const owned = (owner = HUMAN_OWNER): number[] => sim.unit.dense.filter((e) => sim.unit.f.owner[e] === owner);
  /** The live units and buildings of `owner` whose class is called `name`. */
  const ofClass = (name: string, owner = HUMAN_OWNER): number[] => {
    const bp = sim.blueprints.find(owner, name);
    return bp ? owned(owner).filter((e) => sim.unit.f.blueprint[e] === bp.id) : [];
  };
  /** A named object's entity. */
  const named = (name: string): number => {
    const e = room.build.named.get(name);
    if (e === undefined) throw new Error(`no object named ${name}`);
    return e;
  };
  /** Sends units to a tile, side by side, as a player's right-click does. */
  const go = (units: readonly number[], x: number, y: number): void => units.forEach((e, i) => void sim.issueOrder(HUMAN_OWNER, e, x + (i % 3), y + Math.floor(i / 3), -1, false));
  const tileOf = (e: number): [number, number] => [Math.floor(sim.pos.f.x[e] / TILE), Math.floor(sim.pos.f.y[e] / TILE)];
  const state = (key: string): string => d.objectives.find((o) => o.key === key)?.state ?? 'none';
  const states = (): string => d.objectives.map((o) => `${o.key}:${o.state}`).join(' ');
  /** Keys of the lines spoken aloud so far. */
  const heard = (): string[] => spoken.filter((s) => !s.silent).map((s) => s.key);
  return { doc, room, sim, d, run, runUntil, owned, ofClass, named, go, tileOf, state, states, spoken, hints, cues, heard };
}

export type Training = ReturnType<typeof playTraining>;
