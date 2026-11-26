import { DRY, Terrain, type LevelDoc } from '@wst/engine';
import { featureSize, footOf, Occupancy } from './footprint';
import { isValidName, itemBox, type Item } from './objects';

/** The editor's live problems list. Pure: the document in, a list out. */

export interface Problem {
  readonly level: 'error' | 'warning';
  readonly text: string;
  /** A tile to show when the problem is picked, if it has a place. */
  readonly x?: number;
  readonly y?: number;
  /** Where the problem lives, so picking it can open the right tab and select the thing. Absent for problems with no particular place. */
  readonly go?: ProblemTarget;
}

/** The editor tabs a problem can point at (the editor's own tab ids). */
export type ProblemTab = 'terrain' | 'objects' | 'markup' | 'triggers' | 'strings' | 'briefing' | 'rules';
/** The sections of the Level rules tab a problem can point at. */
export type RulesSection = 'victory' | 'defeat' | 'classes' | 'limits';

/** Where a problem is: a tab, and in it the thing to select. Pure data; `resolveProblem` turns it into what the editor does. */
export interface ProblemTarget {
  readonly tab: ProblemTab;
  /** A thing on the map to select (an object, region, marker or path by index). */
  readonly item?: Item;
  /** A faction slot: the start ring or the faction itself (Objects tab, Factions section). */
  readonly faction?: number;
  /** A trigger by index, and a line of its editor text (1-based) to put the cursor on. */
  readonly trigger?: number;
  readonly line?: number;
  /** A dialogue line by key. */
  readonly string?: string;
  /** An objective by key (listed on the Triggers tab). */
  readonly objective?: string;
  /** A section of the Level rules tab. */
  readonly rules?: RulesSection;
  /** A tile to centre on when there is no item. */
  readonly x?: number;
  readonly y?: number;
}

/** What the editor does for a picked problem. `tab` is undefined when the problem only has a tile (stay in this view and centre). */
export interface ProblemView {
  readonly tab?: ProblemTab;
  readonly items: Item[];
  readonly centre?: { readonly x: number; readonly y: number };
  readonly faction?: number;
  readonly trigger?: number;
  readonly line?: number;
  readonly string?: string;
  readonly objective?: string;
  readonly rules?: RulesSection;
}

/** The pure part of picking a problem: its tab, the items to select (only ones that still exist), and the tile to centre on. Undefined when it has no place. */
export function resolveProblem(doc: LevelDoc, p: Problem): ProblemView | undefined {
  const g = p.go;
  if (!g) return p.x === undefined || p.y === undefined ? undefined : { items: [], centre: { x: p.x + 0.5, y: p.y + 0.5 } };
  const box = g.item ? itemBox(doc, g.item) : undefined;
  const item = box ? g.item : undefined;
  const x = g.x ?? p.x;
  const y = g.y ?? p.y;
  const centre = box ? { x: box.x + box.w / 2, y: box.y + box.h / 2 } : x !== undefined && y !== undefined ? { x: x + 0.5, y: y + 0.5 } : undefined;
  return { tab: g.tab, items: item ? [item] : [], centre, faction: g.faction, trigger: g.trigger, line: g.line, string: g.string, objective: g.objective, rules: g.rules };
}

const TAB_NAMES: Record<ProblemTab, string> = { terrain: 'Terrain', objects: 'Objects', markup: 'Regions & paths', triggers: 'Triggers', strings: 'Strings', briefing: 'Briefing', rules: 'Level rules' };

/** The list item's tooltip: where picking the problem goes. Undefined when it goes nowhere (so it is not a link). */
export function problemHint(p: Problem): string | undefined {
  const g = p.go;
  if (!g) return p.x === undefined ? undefined : 'Show on the map';
  if (g.item || g.x !== undefined || (g.faction !== undefined && p.x !== undefined)) return 'Show on the map';
  return `Go to ${TAB_NAMES[g.tab]}`;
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
  const playerFaction = doc.factions.find((f) => f.kind === 'player');
  const start = playerFaction?.start;
  if (!playerFaction || !start || start.type === 'none') return [{ level: 'error', text: 'The player has no start. Give the player faction a drop or a base.', go: { tab: 'objects', faction: playerFaction?.slot } }];
  const t = Terrain.decode(w, h, rows.join(''));
  const from = t.nearestFit(start.x, start.y, DRY, 6);
  if (!from) return [{ level: 'error', text: `The player's start at ${start.x},${start.y} is not on open ground.`, x: start.x, y: start.y, go: { tab: 'objects', faction: playerFaction.slot, x: start.x, y: start.y } }];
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
  const listed: Problem[] = pockets.slice(0, MAX_LISTED).map((p) => ({ level: 'warning', text: `${p.size} tiles of open ground near ${p.x},${p.y} cannot be reached from the player's start.`, x: p.x, y: p.y, go: { tab: 'terrain', x: p.x, y: p.y } }));
  if (pockets.length > MAX_LISTED) listed.push({ level: 'warning', text: `${pockets.length - MAX_LISTED} more pockets of unreachable ground.` });
  return listed;
}

/** Everything the editor reports now: reachability, and what the build said could not be placed as written. */
export function levelProblems(doc: LevelDoc, buildProblems: readonly string[], parseWarnings: readonly string[] = []): Problem[] {
  return [
    ...unreachableGround(doc),
    ...placementProblems(doc),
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
  const goOf = (item?: Item, faction?: number): ProblemTarget => ({ tab: item && item.kind !== 'object' && item.kind !== 'feature' ? 'markup' : 'objects', item, faction });
  const err = (text: string, x?: number, y?: number, item?: Item, faction?: number): void => void out.push({ level: 'error', text, x, y, go: goOf(item, faction) });
  const warn = (text: string, x?: number, y?: number, item?: Item, faction?: number): void => void out.push({ level: 'warning', text, x, y, go: goOf(item, faction) });
  const occ = Occupancy.ofTerrain(doc);
  const at = (x: number, y: number) => `${x},${y}`;
  const why = (fits: boolean, what: string, x: number, y: number, item?: Item): void => {
    if (!fits) err(`${what} at ${at(x, y)} does not fit there: it is off the map, on rock or liquid it cannot use, or overlapping something.`, Math.max(0, x), Math.max(0, y), item);
  };

  for (const [fi, f] of doc.features.entries()) {
    const size = featureSize(f.kind);
    if (f.x < 0 || f.y < 0 || f.x + size > doc.terrain.width || f.y + size > doc.terrain.height) {
      err(`The ${f.kind} at ${at(f.x, f.y)} is off the map.`, Math.max(0, f.x), Math.max(0, f.y), { kind: 'feature', i: fi });
      continue;
    }
    why(occ.featureFits(f.kind, f.x, f.y), `The ${f.kind}`, f.x, f.y, { kind: 'feature', i: fi });
    occ.markFeature(f.kind, f.x, f.y);
  }
  for (const [oi, o] of doc.objects.entries()) {
    if (o.type !== 'field') continue;
    why(occ.fieldFits(o.x, o.y), 'The resource field', o.x, o.y, { kind: 'object', i: oi });
    occ.markField(o.x, o.y);
  }
  const unitsAt = new Set<number>();
  for (const [oi, o] of doc.objects.entries()) {
    if (o.type !== 'unit') continue;
    const it: Item = { kind: 'object', i: oi };
    if (!doc.factions.some((f) => f.slot === o.owner)) {
      err(`A ${o.class} at ${at(o.x, o.y)} belongs to a faction that does not exist.`, o.x, o.y, it);
      continue;
    }
    const foot = footOf(doc, o.owner, o.class);
    if (!foot) {
      err(`"${o.class}" at ${at(o.x, o.y)} is not a class of that faction.`, o.x, o.y, it);
      continue;
    }
    if (foot.structure) {
      why(occ.buildingFits(foot, o.x, o.y), `The ${o.class}`, o.x, o.y, it);
      occ.markBuilding(foot, o.x, o.y);
    } else {
      why(occ.unitFits(foot, o.x, o.y), `The ${o.class}`, o.x, o.y, it);
      const key = o.y * doc.terrain.width + o.x;
      if (unitsAt.has(key)) warn(`Two units stand on tile ${at(o.x, o.y)}; one will be moved aside.`, o.x, o.y, it);
      unitsAt.add(key);
    }
  }

  for (const [ri, r] of doc.regions.entries()) if (r.x < 0 || r.y < 0 || r.x + r.w > doc.terrain.width || r.y + r.h > doc.terrain.height) err(`The region "${r.name}" reaches outside the map.`, Math.max(0, r.x), Math.max(0, r.y), { kind: 'region', i: ri });
  for (const [mi, m] of doc.markers.entries()) if (m.x < 0 || m.y < 0 || m.x >= doc.terrain.width || m.y >= doc.terrain.height) err(`The marker "${m.name}" is off the map.`, undefined, undefined, { kind: 'marker', i: mi });
  for (const [pi, p] of doc.paths.entries()) if (p.points.some((q) => q.x < 0 || q.y < 0 || q.x >= doc.terrain.width || q.y >= doc.terrain.height)) err(`The path "${p.name}" has a point off the map.`, undefined, undefined, { kind: 'path', i: pi });

  // Names: every one valid, none used twice (across objects, regions, markers and paths).
  const seen = new Map<string, string>();
  const claim = (name: string, what: string, x: number, y: number, item: Item): void => {
    if (!isValidName(name)) err(`The ${what} name "${name}" is not valid: letters, digits and underscores, starting with a letter.`, x, y, item);
    const key = name.toLowerCase();
    const holder = seen.get(key);
    if (holder) err(`The name "${name}" is used by both a ${holder} and a ${what}.`, x, y, item);
    else seen.set(key, what);
  };
  doc.objects.forEach((o, i) => o.type === 'unit' && o.name !== undefined && claim(o.name, 'unit or building', o.x, o.y, { kind: 'object', i }));
  doc.regions.forEach((r, i) => claim(r.name, 'region', r.x, r.y, { kind: 'region', i }));
  doc.markers.forEach((m, i) => claim(m.name, 'marker', m.x, m.y, { kind: 'marker', i }));
  doc.paths.forEach((p, i) => claim(p.name, 'path', p.points[0]?.x ?? 0, p.points[0]?.y ?? 0, { kind: 'path', i }));

  if (!doc.factions.some((f) => f.kind === 'player')) err('The level has no player faction. Add one in the Factions panel.', undefined, undefined, undefined);
  if (doc.factions.filter((f) => f.kind === 'player').length > 1) err('The level has more than one player faction. Make all but one of them another kind in the Factions panel.', undefined, undefined, undefined);
  for (const f of doc.factions) {
    if (f.kind === 'neutral') {
      const owns = doc.objects.some((o) => o.type === 'unit' && o.owner === f.slot);
      if (f.start.type !== 'none') err(`${f.name} is neutral, so it cannot have a start. Set its start to "Only what is placed".`, undefined, undefined, undefined, f.slot);
      else if (f.slot !== 0 && !owns) warn(`${f.name} is a neutral faction with no units or buildings placed, so it does nothing in the level.`, undefined, undefined, undefined, f.slot);
      continue;
    }
    if (f.start.type === 'none' && !doc.objects.some((o) => o.type === 'unit' && o.owner === f.slot)) warn(`${f.name} has no units, no buildings and no start, so it has nothing in the level.`, undefined, undefined, undefined, f.slot);
  }
  return out;
}
