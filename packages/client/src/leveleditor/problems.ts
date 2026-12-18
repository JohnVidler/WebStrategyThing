import { DRY, Terrain, type LevelDoc } from '@wst/engine';
import { featureSize, footOf, Occupancy } from './footprint';
import { isValidName } from './objects';
import { missionProblems } from './missionCheck';

/** The editor's live problems list. Pure: the document in, a list out. */

export interface Problem {
  readonly level: 'error' | 'warning' | 'note';
  readonly text: string;
  /** A tile to show when the problem is picked, if it has a place. */
  readonly x?: number;
  readonly y?: number;
  /** The editor tab that shows it ('triggers', 'strings'), for problems that are not on the map. */
  readonly tab?: 'triggers' | 'strings';
  /** The trigger (by position) it is in, and the offset in the script text. */
  readonly trigger?: number;
  readonly at?: number;
  /** The string constant (`S_KEY`) it is about. */
  readonly key?: string;
}

/** Pockets smaller than this many tiles are not worth a line. */
const MIN_POCKET = 4;
const MAX_LISTED = 6;

/**
 * Ground the player's wheeled units cannot reach from the start: open ground cut off by rock, water, lava or chasms.
 * Uses the engine's own rule for where a unit fits (`Terrain.fits` with dry-ground mobility), moving in eight directions
 * without cutting corners. Reported as pockets, biggest first, each with a tile to look at.
 */
export function unreachableGround(doc: LevelDoc): Problem[] {
  const { width: w, height: h, rows } = doc.terrain;
  const start = doc.factions.find((f) => f.kind === 'player')?.start;
  if (!start || start.type === 'none') return [{ level: 'error', text: 'The player has no start. Give the player faction a drop or a base.' }];
  const t = Terrain.decode(w, h, rows.join(''));
  const from = t.nearestFit(start.x, start.y, DRY, 6);
  if (!from) return [{ level: 'error', text: `The player's start at ${start.x},${start.y} is not on open ground.`, x: start.x, y: start.y }];
  const open = (x: number, y: number) => t.fits(x, y, DRY);
  const seen = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  const visit = (x: number, y: number) => {
    const i = y * w + x;
    if (seen[i]) return;
    seen[i] = 1;
    queue[tail++] = i;
  };
  visit(from[0], from[1]);
  while (head < tail) {
    const i = queue[head++];
    const x = i % w;
    const y = (i - x) / w;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if ((dx === 0 && dy === 0) || nx < 0 || ny < 0 || nx >= w || ny >= h || !open(nx, ny)) continue;
        if (dx !== 0 && dy !== 0 && (!open(x + dx, y) || !open(x, y + dy))) continue; // no cutting corners
        visit(nx, ny);
      }
    }
  }
  // What is open but not reached, grouped into 4-connected pockets.
  const pockets: { size: number; x: number; y: number }[] = [];
  const done = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let i = 0; i < w * h; i++) {
    const x = i % w;
    const y = (i - x) / w;
    if (seen[i] || done[i] || !open(x, y)) continue;
    let size = 0;
    stack.length = 0;
    stack.push(i);
    done[i] = 1;
    while (stack.length) {
      const j = stack.pop()!;
      size++;
      const jx = j % w;
      const jy = (j - jx) / w;
      for (const [nx, ny] of [[jx - 1, jy], [jx + 1, jy], [jx, jy - 1], [jx, jy + 1]]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const k = ny * w + nx;
        if (!seen[k] && !done[k] && open(nx, ny)) (done[k] = 1), stack.push(k);
      }
    }
    if (size >= MIN_POCKET) pockets.push({ size, x, y });
  }
  pockets.sort((a, b) => b.size - a.size);
  const listed: Problem[] = pockets.slice(0, MAX_LISTED).map((p) => ({ level: 'warning', text: `${p.size} tiles of open ground near ${p.x},${p.y} cannot be reached from the player's start.`, x: p.x, y: p.y }));
  if (pockets.length > MAX_LISTED) listed.push({ level: 'warning', text: `${pockets.length - MAX_LISTED} more pockets of unreachable ground.` });
  return listed;
}

/** Everything the editor reports now: reachability, and what the build said could not be placed as written. */
export function levelProblems(doc: LevelDoc, buildProblems: readonly string[], parseWarnings: readonly string[] = []): Problem[] {
  return [
    ...unreachableGround(doc),
    ...placementProblems(doc),
    ...missionProblems(doc),
    ...buildProblems.map((text): Problem => ({ level: 'warning', text })),
    ...parseWarnings.map((text): Problem => ({ level: 'warning', text: `When the file was read: ${text}` })),
  ];
}

/**
 * What is wrong with what is placed, in the order the engine builds a level (features, fields, then units and buildings, each later thing
 * judged against the earlier ones): off the map, on rock or liquid it cannot use, overlapping, duplicate or invalid names, a level
 * with no player, and a faction that has nothing and nowhere to start. Each line with a place carries a tile to look at.
 */
export function placementProblems(doc: LevelDoc): Problem[] {
  const out: Problem[] = [];
  const err = (text: string, x?: number, y?: number): void => void out.push({ level: 'error', text, x, y });
  const warn = (text: string, x?: number, y?: number): void => void out.push({ level: 'warning', text, x, y });
  const occ = Occupancy.ofTerrain(doc);
  const at = (x: number, y: number) => `${x},${y}`;
  const why = (fits: boolean, what: string, x: number, y: number): void => {
    if (!fits) err(`${what} at ${at(x, y)} does not fit there: it is off the map, on rock or liquid it cannot use, or overlapping something.`, Math.max(0, x), Math.max(0, y));
  };

  for (const f of doc.features) {
    const size = featureSize(f.kind);
    if (f.x < 0 || f.y < 0 || f.x + size > doc.terrain.width || f.y + size > doc.terrain.height) {
      err(`The ${f.kind} at ${at(f.x, f.y)} is off the map.`, Math.max(0, f.x), Math.max(0, f.y));
      continue;
    }
    why(occ.featureFits(f.kind, f.x, f.y), `The ${f.kind}`, f.x, f.y);
    occ.markFeature(f.kind, f.x, f.y);
  }
  for (const o of doc.objects) {
    if (o.type !== 'field') continue;
    why(occ.fieldFits(o.x, o.y), 'The resource field', o.x, o.y);
    occ.markField(o.x, o.y);
  }
  const unitsAt = new Set<number>();
  for (const o of doc.objects) {
    if (o.type !== 'unit') continue;
    if (!doc.factions.some((f) => f.slot === o.owner)) {
      err(`A ${o.class} at ${at(o.x, o.y)} belongs to a faction that does not exist.`, o.x, o.y);
      continue;
    }
    const foot = footOf(doc, o.owner, o.class);
    if (!foot) {
      err(`"${o.class}" at ${at(o.x, o.y)} is not a class of that faction.`, o.x, o.y);
      continue;
    }
    if (foot.structure) {
      why(occ.buildingFits(foot, o.x, o.y), `The ${o.class}`, o.x, o.y);
      occ.markBuilding(foot, o.x, o.y);
    } else {
      why(occ.unitFits(foot, o.x, o.y), `The ${o.class}`, o.x, o.y);
      const key = o.y * doc.terrain.width + o.x;
      if (unitsAt.has(key)) warn(`Two units stand on tile ${at(o.x, o.y)}; one will be moved aside.`, o.x, o.y);
      unitsAt.add(key);
    }
  }

  for (const r of doc.regions) if (r.x < 0 || r.y < 0 || r.x + r.w > doc.terrain.width || r.y + r.h > doc.terrain.height) err(`The region "${r.name}" reaches outside the map.`, Math.max(0, r.x), Math.max(0, r.y));
  for (const m of doc.markers) if (m.x < 0 || m.y < 0 || m.x >= doc.terrain.width || m.y >= doc.terrain.height) err(`The marker "${m.name}" is off the map.`);
  for (const p of doc.paths) if (p.points.some((q) => q.x < 0 || q.y < 0 || q.x >= doc.terrain.width || q.y >= doc.terrain.height)) err(`The path "${p.name}" has a point off the map.`);

  // Names: every one valid, none used twice (across objects, regions, markers and paths).
  const seen = new Map<string, string>();
  const claim = (name: string, what: string, x: number, y: number): void => {
    if (!isValidName(name)) err(`The ${what} name "${name}" is not valid: letters, digits and underscores, starting with a letter.`, x, y);
    const key = name.toLowerCase();
    const holder = seen.get(key);
    if (holder) err(`The name "${name}" is used by both a ${holder} and a ${what}.`, x, y);
    else seen.set(key, what);
  };
  for (const o of doc.objects) if (o.type === 'unit' && o.name !== undefined) claim(o.name, 'unit or building', o.x, o.y);
  for (const r of doc.regions) claim(r.name, 'region', r.x, r.y);
  for (const m of doc.markers) claim(m.name, 'marker', m.x, m.y);
  for (const p of doc.paths) claim(p.name, 'path', p.points[0]?.x ?? 0, p.points[0]?.y ?? 0);

  if (!doc.factions.some((f) => f.kind === 'player')) err('The level has no player faction. Add one in the Factions panel.');
  for (const f of doc.factions) {
    if (f.kind === 'neutral') continue;
    if (f.start.type === 'none' && !doc.objects.some((o) => o.type === 'unit' && o.owner === f.slot)) warn(`${f.name} has no units, no buildings and no start, so it has nothing in the level.`);
  }
  return out;
}
