import { applyTick, BASE_ANCHOR, createLevelMatch, encodeTick, setUpPlayer, Sky, Terrain, toInfo, type LevelBuild, type LevelDoc, type TickInfo } from '@wst/engine';
import { levelColours } from '../factionColours';
import { setOwnerColours } from '../renderer';
import type { ClientState } from '../state';

/**
 * The editor's view feed (Spike B): what `main.ts` does for `welcome`, `blueprints` and one full tick, with no server.
 * A simulation is built from the document and never stepped; its world is encoded once (a full snapshot, exactly what a
 * joining player gets) and applied to the `ClientState` the unchanged renderer draws. No DOM here: tests drive it.
 *
 * What the renderer needed that only a live match gives, and how the feed supplies it:
 *  - the terrain (`welcome`): decoded from the document's rows. The renderer caches ground and liquid outlines on
 *    `terrain.shape`, and a freshly decoded terrain always starts at 0, so each feed gives it a new, rising `shape`;
 *  - the class list (`blueprints`): registered from the simulation's registry;
 *  - an owner for the view: `myId` is the player's faction, `spectating` is on (so the camera does not hunt for the
 *    player's base and nothing is "mine"), `fog` is off and `vision` stays empty, so there is no fog tint at all;
 *  - the sky: forced to dry and full daylight so the map reads the same at any time (the editor never ticks);
 *  - the change lists: `applyTick` fills them for `Renderer.sync`, which the caller runs before `world.flush()`.
 */

/** Rising counter handed to each fed terrain as its `shape`, so the renderer never mistakes a new map for the old one. */
let shapeEpoch = 0;

export interface FeedResult {
  /** The built simulation (not stepped): owners, named objects and what could not be placed. */
  readonly build: LevelBuild;
  /** What `applyTick` reported: pass it to `Renderer.sync`, then call `state.world.flush()`. */
  readonly info: TickInfo;
  /** Everything wrong that building and starting the level reported. */
  readonly problems: string[];
  /** Size of the encoded snapshot. */
  readonly bytes: number;
}

/** The player's owner id in the built world (slot to owner is the identity unless the document says otherwise). */
export function playerOwner(doc: LevelDoc, build?: LevelBuild): number {
  const player = doc.factions.find((f) => f.kind === 'player');
  return player ? (build?.owners.get(player.slot) ?? player.slot) : 1;
}

/** Builds the document's world, shows the starter base of any `base` start, and puts the whole thing into `state`. */
export function feedLevel(doc: LevelDoc, state: ClientState): FeedResult {
  const build = createLevelMatch(doc);
  const problems = [...build.problems];
  for (const start of build.pendingStarts) {
    if (start.faction.start.type !== 'base') continue; // a drop is shown by the editor's own marker
    const { x, y } = start.faction.start;
    try {
      setUpPlayer(build.sim, start.owner, { flipX: false, flipY: false, offsetX: x - BASE_ANCHOR.x, offsetY: y - BASE_ANCHOR.y }, start.faction.matter);
    } catch (err) {
      problems.push(`The base of ${start.faction.name} at ${x},${y} could not be placed (${err instanceof Error ? err.message : String(err)}).`);
    }
  }
  const sim = build.sim;

  // `welcome`
  state.resetSession();
  state.myId = playerOwner(doc, build);
  state.seed = doc.seed;
  state.tick = 0;
  state.tickRate = 10;
  state.setClimate(undefined);
  setOwnerColours(new Map(Object.entries(levelColours(doc.factions, build.owners)).map(([k, v]) => [Number(k), v])));
  state.terrain = Terrain.decode(doc.terrain.width, doc.terrain.height, doc.terrain.rows.join(''));
  state.terrain.shape = ++shapeEpoch;
  state.fog = false;
  state.spectating = true;
  state.inLobby = false;
  state.devSun = 100;
  state.setSky(Sky.Dry, 100, 0);
  state.vision = new Uint8Array(0);

  // `blueprints`
  for (const bp of sim.blueprints.all()) state.blueprints.register(toInfo(bp));

  // the first full tick
  const data = encodeTick(sim.world, 0, [], true);
  const info = applyTick(state.world, data);
  state.refreshStructures();
  state.afterTick();
  return { build, info, problems, bytes: data.length };
}
