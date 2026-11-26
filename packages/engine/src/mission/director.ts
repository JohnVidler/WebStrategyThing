import { compileProgram, type FlowProgram } from '../flow/compile';
import type { FlowHost } from '../flow/host';
import { serialize } from '../flow/ir';
import { createFlow, enqueue, raise, resumeBlocked, runFlow, running, textAt, Fault, FAULT_NAMES, type FlowState, type RunHooks } from '../flow/run';
import { TextPool } from '../flow/textPool';
import { parseText } from '../flow/text';
import type { Blueprint } from '../game/blueprint';
import { DRONE_PRESETS, NEUTRAL_CLASS, STARTER_CLASSES, type ClassTemplate } from '../game/content';
import { devGive, devSpawn } from '../game/dev';
import { dropOf, scheduleDropAt, type DropPlan } from '../game/drop';
import { defineClassOnce } from '../game/map';
import { TILE } from '../game/rules';
import type { Simulation } from '../game/simulation';
import type { LevelBuild } from '../level/build';
import type { LevelDoc } from '../level/types';
import type { ActiveCue, CueBody, SceneSnapshot } from '../net/protocol';
import { MISSION_API, MissionEvent, missionHostFor, MISSION_CONSTANTS, type MissionCalls } from './host';
import { clampTicks, clampZoom, SCENE_LIMITS, sayTicks } from './scene';
import { levelNames, mangle, OBJECTIVE_STATES, readMissionScript, type MissionNames, type MissionScript, type ObjectiveState, type TriggerMeta } from './script';

/**
 * Runs a level's mission script. Built from a level document and what `createLevelMatch` made of it; the server
 * (`Match`) calls `step()` once per tick after `sim.step()` and before `sim.commit()`, so it can read that tick's
 * deaths and finished sites. Deterministic: it draws no random numbers, reads no clock, and visits things in a
 * fixed order. It has no sockets: what the server must tell clients is left in `created`, `weatherChanged`, and
 * the objective list (`revision` counts its changes).
 */

/** Cycles the mission flow may spend in one step (a handler may still use at most `COST.HANDLER_LIMIT` in one run). */
export const MISSION_CYCLES_PER_TICK = 16_384;
export const MISSION_QUEUE = 256;
export const MISSION_LIMITS = {
  /** Regions whose membership is tracked (those named by Entered and Left blocks), each checked every `regionInterval` ticks. */
  watchedRegions: 16,
  regionInterval: 5,
  /** Units seen in one region in one scan, and events raised from one scan. */
  regionScan: 512,
  regionEvents: 16,
  heldInterval: 10,
  heldHandlers: 8,
  spawnCount: 16,
  /** Lists a script can hold at once, members in one list, and units that may be given an object id by `listAt`. */
  lists: 64,
  listMembers: 64,
  runtimeObjects: 256,
  timers: 16,
  log: 200,
  history: 256,
  /** Repeated faults of the flow in one step (each disables one trigger). */
  faultsPerStep: 8,
  /** Damaged events raised in one step, things one `explode` hits, and ObjectiveDone events raised in one step. */
  damagedEvents: 4,
  blast: 64,
  objectiveEvents: 16,
  blastRadius: 12,
} as const;

/** A cue the server must send to the clients (the director has no sockets: it leaves them in `outbox`). */
export interface OutCue {
  readonly id: number;
  readonly ticks: number;
  readonly body: CueBody;
}

/** A cue still showing, as the director keeps it. `end` is a scene-clock tick; Infinity for a camera or fade, which last until replaced or the scene ends. */
interface LiveCue {
  readonly id: number;
  readonly ticks: number;
  readonly end: number;
  readonly body: CueBody;
}

const isMark = (c: LiveCue): boolean => c.body.kind !== 'say' && c.body.kind !== 'camera' && c.body.kind !== 'fade';
const isSceneCue = (c: LiveCue): boolean => !isMark(c);

/**
 * A list is a whole number, like everything in a mission script: `LIST_BASE + generation * lists + slot`. Calls that
 * take an object (`order`, `setHp`, ...) also take a list and act on each member still alive. The generation makes a
 * freed or reclaimed list's old number refer to nothing instead of to whichever list reuses the slot.
 */
export const LIST_BASE = 1_000_000;
const LIST_GENERATIONS = 1000;

/** A trigger's starts are logged at most this often (ticks), so a fast `Every` cannot flood the log. */
const LOG_TRIGGER_GAP = 20;
const HOLD_UNTIL =0x3fffffff;
const BUILT_IN: readonly ClassTemplate[] = [...STARTER_CLASSES, ...DRONE_PRESETS, NEUTRAL_CLASS];

export interface MissionLogEntry {
  readonly tick: number;
  readonly text: string;
}

export interface ObjectiveInfo {
  readonly key: string;
  readonly text: string;
  state: ObjectiveState;
}

export type MissionOutcome = 'none' | 'won' | 'lost';

export class MissionDirector implements MissionCalls {
  readonly sim: Simulation;
  readonly doc: LevelDoc;
  readonly names: MissionNames;
  readonly mission: MissionScript;
  readonly host: FlowHost;
  /** What was wrong with the script or the level's names; the level still plays (with no triggers if the script does not compile). */
  readonly problems: string[] = [];
  readonly program: FlowProgram | undefined;
  readonly fs: FlowState | undefined;
  /** Triggers by handler index (a handler with no entry in the stored list gets a default). */
  readonly triggers: readonly TriggerMeta[];
  readonly enabled: Uint8Array;
  outcome: MissionOutcome = 'none';
  readonly objectives: ObjectiveInfo[];
  /** Counts changes of the objective list, so a server knows when to resend it. */
  revision = 0;
  readonly history: { tick: number; key: string; state: ObjectiveState }[] = [];
  readonly log: MissionLogEntry[] = [];
  /** Classes made for a faction by the mission since the server last looked: tell the clients, then empty it. */
  readonly created: Blueprint[] = [];
  /** The mission forced the weather since the server last looked: tell the clients, then clear it. */
  weatherChanged = false;
  /** Steps taken: the scene clock `wait` counts in. It runs once per server tick whether or not the world steps. */
  clock = 0;
  /** Cues made since the server last looked: send them to the clients, then empty it. */
  readonly outbox: OutCue[] = [];
  /** Triggers that faulted, by name. */
  readonly faulted: string[] = [];

  private readonly owners: ReadonlyMap<number, number>;
  private readonly slotOf = new Map<number, number>();
  private readonly objectHandles: number[] = [];
  private readonly nameOf = new Map<number, number>();
  /** The lists of the script by slot (world handles of the members, in the order they were added), and each slot's generation. */
  private readonly lists: (number[] | undefined)[] = [];
  /** Text the script joins while it runs, kept across statements so it can sit in variables. */
  private readonly textPool = new TextPool();
  /** The level's constants split by prefix (`T_`, `R_`, ...; none for the built-ins), so `lookup` goes straight to one small table. */
  private lookupTables: Map<string, Map<string, number>> | undefined;
  private readonly listGen: number[] = [];
  private readonly targets: number[] = [];
  private readonly classIndex = new Map<string, number>();
  private started = false;
  private readonly waits: { token: number; due: number; handler: number }[] = [];
  private sceneOn = false;
  private scenePausing = false;
  private sceneOwner = -1;
  private sceneStart = 0;
  private skipping = false;
  private cueSeq = 0;
  private cuesThisStep = 0;
  private readonly live: LiveCue[] = [];
  private readonly timers: number[] = [];
  /** Per handler: its settings as numbers (see `settingsOf`), and when an Every is next due. */
  private readonly settings: Int32Array[] = [];
  private readonly everyDue: Int32Array;
  private readonly heldActive: Uint8Array;
  private readonly heldList: number[] = [];
  private readonly timerIds: (readonly number[] | undefined)[] = [];
  private readonly regionList: number[] = [];
  private readonly regionMembers: Map<number, number>[] = [];
  private readonly regionPrimed: boolean[] = [];
  private readonly scratch = new Int32Array(MISSION_LIMITS.regionScan);
  private scratchLen = 0;
  private scanRegion = -1;
  private readonly now = new Set<number>();
  private lastDropped = 0;
  /** Objectives that became DONE or FAILED, as (objective, state) pairs, until the next step raises ObjectiveDone for them. */
  private readonly doneEvents: number[] = [];
  private readonly blast: number[] = [];
  private blastX = 0;
  private blastY = 0;
  private blastR2 = 0;
  private readonly blastFn = (e: number): void => this.blastVisit(e);
  /** Drops the mission scheduled since the server last looked: tell the player's client (`sendDrop`), then empty it. */
  readonly drops: DropPlan[] = [];
  /** Owners whose computer player is switched off by `aiOff`: the server skips their controllers. */
  readonly aiOffOwners = new Set<number>();
  /** Entries ever noted (the log is a ring of the newest `MISSION_LIMITS.log`), so a server can send only what is new. */
  logSeq = 0;
  /** Per trigger: the tick before which its starts are not logged again (an Every at one tick would flood the log), and whether a start was logged. */
  private logQuiet = new Int32Array(0);
  private logStarted = new Uint8Array(0);
  private readonly logHooks: RunHooks = {
    start: (h) => {
      if (this.sim.tick < this.logQuiet[h]) return;
      this.logQuiet[h] = this.sim.tick + LOG_TRIGGER_GAP;
      this.logStarted[h] = 1;
      this.note(`trigger ${this.triggers[h]?.name ?? `#${h}`} started (${this.program?.handlers[h]?.event.name ?? '?'})`);
    },
    end: (h) => {
      if (this.logStarted[h] !== 1) return;
      this.logStarted[h] = 0;
      if (!this.fs?.fault) this.note(`trigger ${this.triggers[h]?.name ?? `#${h}`} finished`);
    },
  };
  // The event being raised, for `accept`.
  private f0 = 0;
  private f1 = 0;
  private f2 = 0;
  private readonly acceptFn = (h: number): boolean => this.accept(h);
  private readonly visitFn = (e: number): void => this.visit(e);
  private readonly cycles: number;

  constructor(doc: LevelDoc, build: LevelBuild, options: { cyclesPerTick?: number } = {}) {
    this.sim = build.sim;
    this.doc = doc;
    this.owners = build.owners;
    this.cycles = options.cyclesPerTick ?? MISSION_CYCLES_PER_TICK;
    for (const [slot, owner] of build.owners) this.slotOf.set(owner, slot);
    const read = readMissionScript(doc.triggers);
    this.mission = read.mission;
    this.problems.push(...read.problems);
    this.names = levelNames(doc, this.mission, MISSION_CONSTANTS);
    this.problems.push(...this.names.problems);
    this.host = missionHostFor(this.names.constants);
    this.names.classes.forEach((c, i) => this.classIndex.set(c, i));
    this.objectives = this.mission.objectives.map((d) => ({ key: d.key, text: d.text, state: d.state }));
    this.names.objects.forEach((n, i) => {
      const e = build.named.get(n);
      this.objectHandles.push(e === undefined ? -1 : this.sim.world.handle(e));
      if (e !== undefined) this.nameOf.set(e, i);
    });

    let program: FlowProgram | undefined;
    if (this.mission.script.trim()) {
      const parsed = parseText(this.mission.script, this.host);
      if (parsed.errors.length) for (const e of parsed.errors.slice(0, 20)) this.problems.push(`Script: ${e.message}`);
      else {
        try {
          program = compileProgram(serialize(parsed.doc), this.host);
        } catch (err) {
          this.problems.push(`Script: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
    this.program = program;
    this.sim.trackHits = !!program?.byEvent[MissionEvent.Damaged];
    const n = program?.handlers.length ?? 0;
    if (n > this.mission.triggers.length) this.problems.push(`The script has ${n} triggers but ${this.mission.triggers.length} are described; the rest are called triggerN and armed.`);
    if (n < this.mission.triggers.length) this.problems.push(`${this.mission.triggers.length} triggers are described but the script has ${n}; the extra ones are ignored.`);
    const triggers: TriggerMeta[] = [];
    for (let i = 0; i < n; i++) triggers.push(this.mission.triggers[i] ?? { name: `trigger${i + 1}`, enabled: true, once: false });
    this.triggers = triggers;
    this.enabled = new Uint8Array(n);
    this.everyDue = new Int32Array(n);
    this.heldActive = new Uint8Array(n);
    this.logQuiet = new Int32Array(n);
    this.logStarted = new Uint8Array(n);
    if (program) {
      this.fs = createFlow(program, 4096, MISSION_QUEUE, 0);
      // Nothing may run until the first step: boot raises no events for this host (it has no Spawned).
      const regions: number[] = [];
      program.handlers.forEach((h, i) => {
        this.enabled[i] = triggers[i].enabled ? 1 : 0;
        const s = this.settingsOf(h.event.id, h.config, h.event.config);
        this.settings[i] = s;
        if (h.event.id === MissionEvent.Entered || h.event.id === MissionEvent.Left) {
          const r = s[0];
          if (r >= 0 && r < doc.regions.length && !regions.includes(r)) regions.push(r);
        }
        if (h.event.id === MissionEvent.Held && this.heldList.length < MISSION_LIMITS.heldHandlers) this.heldList.push(i);
        if (h.event.id === MissionEvent.Timer) this.timerIds[i] = (h.config.ids as readonly number[] | undefined) ?? [];
      });
      if (regions.length > MISSION_LIMITS.watchedRegions) this.problems.push(`Triggers watch ${regions.length} regions; only the first ${MISSION_LIMITS.watchedRegions} are tracked.`);
      for (const r of regions.slice(0, MISSION_LIMITS.watchedRegions)) {
        this.regionList.push(r);
        this.regionMembers.push(new Map());
        this.regionPrimed.push(false);
      }
    }
    for (const p of this.problems) this.note(`problem: ${p}`);
  }

  // --- stepping ---------------------------------------------------------------------------------

  /**
   * One mission step: the scene clock advances, due waits resume, this tick's events are raised, and the flow runs.
   * `worldMoved` is false while a scene holds the world (the server did not step it): only the scene clock and what
   * waits on it go on, so the periodic and world events (`Every`, `Timer`, regions, deaths, builds, thresholds) do not
   * fire against a world that did not change.
   */
  step(worldMoved = true): void {
    this.clock++;
    this.cuesThisStep = 0;
    for (let i = this.live.length - 1; i >= 0; i--) if (this.live[i].end <= this.clock) this.live.splice(i, 1);
    const fs = this.fs;
    if (!fs) return;
    const tick = this.sim.tick;
    this.wake(fs);
    if (!this.started) {
      this.started = true;
      this.raiseEvent(MissionEvent.Start, 0, 0, 0, 0);
      const every = this.program!.byEvent[MissionEvent.Every];
      if (every) for (const h of every) this.everyDue[h] = tick + this.settings[h][0];
    }
    if (this.doneEvents.length) this.raiseObjectives();
    if (worldMoved) {
      this.raiseEvery(tick);
      this.raiseTimers(tick);
      this.scanRegions(tick);
      this.raiseHits();
      this.raiseDeaths();
      this.raiseBuilt();
      this.raiseProduced();
      if (tick % MISSION_LIMITS.heldInterval === 0) this.checkHeld();
    }
    this.run(fs);
    if (this.sceneOn) this.keepScene(fs);
  }

  /** A scene ends when the trigger that started it has finished (it never called `endCutscene`), and is skipped when it runs far too long. */
  private keepScene(fs: FlowState): void {
    if (this.clock - this.sceneStart >= SCENE_LIMITS.sceneMax && !this.skipping) {
      this.note('the scene ran too long and was skipped');
      this.skipScene();
      return;
    }
    const owner = this.sceneOwner;
    if (fs.parked.some((p) => p.handler === owner) || fs.pendings.some((p) => p !== undefined && p.handler === owner) || fs.running === owner) return;
    this.note('the scene ended because its trigger finished');
    this.endScene();
  }

  /** Settings of a handler as numbers in the order of the event's schema (lists are left out; they are read where needed). */
  private settingsOf(_id: number, config: Readonly<Record<string, unknown>>, schema: readonly { name: string; type: string; default: unknown }[]): Int32Array {
    const out = new Int32Array(schema.length);
    schema.forEach((f, i) => {
      const v = config[f.name] ?? f.default;
      out[i] = typeof v === 'number' ? v : 0;
    });
    return out;
  }

  private raiseEvent(id: number, a0: number, a1: number, a2: number, a3: number): number {
    return this.program!.byEvent[id] ? raise(this.fs!, id, a0, a1, a2, a3, this.acceptFn) : 0;
  }

  /** The filter `raise` applies: the trigger must be armed and its settings must match the event being raised. A `once` trigger disarms as it is taken. */
  private accept(h: number): boolean {
    if (this.enabled[h] !== 1) return false;
    const s = this.settings[h];
    let ok = true;
    switch (this.program!.handlers[h].event.id) {
      case MissionEvent.Entered:
      case MissionEvent.Left:
        ok = s[0] === this.f0 && (s[1] < 0 || s[1] === this.f1);
        break;
      case MissionEvent.Destroyed:
        ok = (s[0] < 0 || s[0] === this.f0) && (s[1] < 0 || s[1] === this.f1) && (s[2] < 0 || s[2] === this.f2);
        break;
      case MissionEvent.Built:
        ok = (s[0] < 0 || s[0] === this.f1) && (s[1] < 0 || s[1] === this.f2);
        break;
      case MissionEvent.ObjectiveDone:
        ok = (s[0] < 0 || s[0] === this.f0) && (s[1] < 0 || s[1] === this.f1);
        break;
      case MissionEvent.Produced:
        ok = (s[0] < 0 || s[0] === this.f1) && (s[1] < 0 || s[1] === this.f2);
        break;
      case MissionEvent.Damaged:
        ok = (s[0] < 0 || s[0] === this.f0) && (s[1] < 0 || s[1] === this.f1) && (s[2] < 0 || s[2] === this.f2);
        break;
      case MissionEvent.Timer: {
        const ids = this.timerIds[h];
        ok = !ids || ids.length === 0 || ids.includes(this.f0);
        break;
      }
      default:
        break;
    }
    if (ok && this.triggers[h].once) this.enabled[h] = 0;
    return ok;
  }

  /** Starts a handler directly (periodic and threshold events, and the dev command). Returns false if it is not armed. */
  private fireHandler(h: number, force = false): boolean {
    if (!force && this.enabled[h] !== 1) return false;
    if (!force && this.triggers[h].once) this.enabled[h] = 0;
    return enqueue(this.fs!, h, 0, 0, 0, 0);
  }

  private raiseEvery(tick: number): void {
    const every = this.program!.byEvent[MissionEvent.Every];
    if (!every) return;
    for (const h of every) {
      if (tick < this.everyDue[h]) continue;
      this.everyDue[h] = tick + this.settings[h][0];
      this.fireHandler(h);
    }
  }

  private raiseTimers(tick: number): void {
    const t = this.timers;
    for (let i = 0; i < t.length; i += 2) {
      if (tick < t[i]) continue;
      const id = t[i + 1];
      t.splice(i, 2);
      i -= 2;
      this.f0 = id;
      this.raiseEvent(MissionEvent.Timer, id, 0, 0, 0);
    }
  }

  // --- regions ----------------------------------------------------------------------------------

  private inside(region: number, tx: number, ty: number): boolean {
    const r = this.doc.regions[region];
    return r !== undefined && tx >= r.x && ty >= r.y && tx < r.x + r.w && ty < r.y + r.h;
  }

  private visit(e: number): void {
    const sim = this.sim;
    if (this.scratchLen >= this.scratch.length || !sim.unit.has(e) || sim.isSite(e) || sim.stats(e).structure) return;
    if (this.inside(this.scanRegion, sim.tileX(sim.pos.f.x[e]), sim.tileY(sim.pos.f.y[e]))) this.scratch[this.scratchLen++] = e;
  }

  private scanRegions(tick: number): void {
    const sim = this.sim;
    for (let k = 0; k < this.regionList.length; k++) {
      if ((tick + k) % MISSION_LIMITS.regionInterval !== 0) continue;
      const region = this.regionList[k];
      const r = this.doc.regions[region];
      this.scanRegion = region;
      this.scratchLen = 0;
      sim.spatial.forEachInRadius((r.x + r.w / 2) * TILE, (r.y + r.h / 2) * TILE, (Math.hypot(r.w, r.h) / 2 + 1) * TILE, this.visitFn);
      const members = this.regionMembers[k];
      const primed = this.regionPrimed[k];
      let raised = 0;
      this.now.clear();
      for (let i = 0; i < this.scratchLen; i++) {
        const e = this.scratch[i];
        const h = sim.world.handle(e);
        this.now.add(h);
        if (members.has(h)) continue;
        const slot = this.slotOf.get(sim.unit.f.owner[e]) ?? -1;
        const u = this.nameOf.get(e) ?? -1;
        members.set(h, slot * 8192 + (u + 1));
        if (primed && raised++ < MISSION_LIMITS.regionEvents) this.raiseRegion(MissionEvent.Entered, region, slot, u);
      }
      for (const [h, packed] of members) {
        if (this.now.has(h)) continue;
        members.delete(h);
        if (primed && raised++ < MISSION_LIMITS.regionEvents) this.raiseRegion(MissionEvent.Left, region, Math.floor(packed / 8192), (packed % 8192) - 1);
      }
      this.regionPrimed[k] = true;
      if (raised > MISSION_LIMITS.regionEvents) this.note(`region ${this.names.regions[region]}: ${raised - MISSION_LIMITS.regionEvents} events over the limit were skipped`);
    }
  }

  private raiseRegion(id: number, region: number, slot: number, unit: number): void {
    this.f0 = region;
    this.f1 = slot;
    this.raiseEvent(id, unit, slot, 0, 0);
  }

  // --- deaths, buildings, thresholds --------------------------------------------------------------

  private raiseDeaths(): void {
    const d = this.sim.deaths;
    for (let i = 0; i < d.length; i += 3) {
      const e = d[i];
      const u = this.nameOf.get(e) ?? -1;
      if (u >= 0) this.nameOf.delete(e);
      if (!this.program!.byEvent[MissionEvent.Destroyed]) continue;
      const slot = this.slotOf.get(d[i + 1]) ?? -1;
      this.f0 = u;
      this.f1 = this.classIndex.get(this.sim.blueprints.get(d[i + 2])?.name ?? '') ?? -2;
      this.f2 = slot;
      this.raiseEvent(MissionEvent.Destroyed, u, slot, 0, 0);
    }
  }

  private raiseBuilt(): void {
    const b = this.sim.finishedSites;
    if (!this.program!.byEvent[MissionEvent.Built]) return;
    for (let i = 0; i < b.length; i += 3) {
      const slot = this.slotOf.get(b[i + 1]) ?? -1;
      this.f1 = this.classIndex.get(this.sim.blueprints.get(b[i + 2])?.name ?? '') ?? -2;
      this.f2 = slot;
      this.raiseEvent(MissionEvent.Built, slot, 0, 0, 0);
    }
  }

  private classOfBlueprint(id: number): number {
    return this.classIndex.get(this.sim.blueprints.get(id)?.name ?? '') ?? -2;
  }

  /** ObjectiveDone for the objectives that ended since the last step (set by script or dev tool), at most `objectiveEvents` a step. */
  private raiseObjectives(): void {
    const d = this.doneEvents;
    if (!this.program!.byEvent[MissionEvent.ObjectiveDone]) {
      d.length = 0;
      return;
    }
    const n = Math.min(d.length, MISSION_LIMITS.objectiveEvents * 2);
    for (let i = 0; i < n; i += 2) {
      this.f0 = d[i];
      this.f1 = d[i + 1];
      this.raiseEvent(MissionEvent.ObjectiveDone, d[i], d[i + 1], 0, 0);
    }
    if (d.length > n) this.note(`${(d.length - n) / 2} ObjectiveDone events over the limit were skipped`);
    d.length = 0;
  }

  /** Produced for the units factories finished this tick and the sites finished into buildings (the latter also raise Built). */
  private raiseProduced(): void {
    if (!this.program!.byEvent[MissionEvent.Produced]) return;
    const sim = this.sim;
    for (let pass = 0; pass < 2; pass++) {
      const b = pass === 0 ? sim.produced : sim.finishedSites;
      for (let i = 0; i < b.length; i += 3) {
        const e = b[i];
        if (!sim.unit.has(e)) continue;
        const slot = this.slotOf.get(b[i + 1]) ?? -1;
        this.f1 = this.classOfBlueprint(b[i + 2]);
        this.f2 = slot;
        if (!this.produceWanted()) continue;
        this.raiseEvent(MissionEvent.Produced, this.objectFor(e), slot, 0, 0);
      }
    }
  }

  /** Is some armed Produced trigger interested in (f1, f2)? Checked first so `objectFor` only spends an object number on a unit a trigger will see. */
  private produceWanted(): boolean {
    for (const h of this.program!.byEvent[MissionEvent.Produced] ?? []) {
      const s = this.settings[h];
      if (this.enabled[h] === 1 && (s[0] < 0 || s[0] === this.f1) && (s[1] < 0 || s[1] === this.f2)) return true;
    }
    return false;
  }

  /** Damaged for this tick's hits, at most `damagedEvents` a step that a trigger took; the rest are counted in the log. */
  private raiseHits(): void {
    const h = this.sim.hits;
    if (h.length === 0 || !this.program!.byEvent[MissionEvent.Damaged]) return;
    let raised = 0;
    let skipped = 0;
    for (let i = 0; i < h.length; i += 4) {
      if (raised >= MISSION_LIMITS.damagedEvents) {
        skipped++;
        continue;
      }
      const slot = this.slotOf.get(h[i + 1]) ?? -1;
      const u = this.nameOf.get(h[i]) ?? -1;
      this.f0 = u;
      this.f1 = this.classOfBlueprint(h[i + 2]);
      this.f2 = slot;
      if (this.raiseEvent(MissionEvent.Damaged, u, slot, h[i + 3], 0) > 0) raised++;
    }
    if (skipped > 0) this.note(`Damaged: ${skipped} hits after the first ${MISSION_LIMITS.damagedEvents} events of a step were not looked at`);
  }

  private checkHeld(): void {
    for (const h of this.heldList) {
      const s = this.settings[h]; // faction, what, atLeast, class
      const owner = this.owners.get(s[0]);
      if (owner === undefined) continue;
      const value = s[1] === 0 ? this.sim.pool(owner) : this.countUnits(owner, s[3], -1);
      const reached = value >= s[2] ? 1 : 0;
      if (reached === 1 && this.heldActive[h] === 0) this.fireHandler(h);
      this.heldActive[h] = reached;
    }
  }

  // --- running ----------------------------------------------------------------------------------

  /** Resumes a suspended handler now; if the queue is full it is tried again at the next step. */
  private release(token: number): void {
    if (!resumeBlocked(this.fs!, token, 0)) this.waits.push({ token, due: this.clock, handler: this.fs!.running });
  }

  /** Is the handler running now the one that started a scene that is being skipped? Its blocking calls return at once and it sends no cues. */
  private skipActive(): boolean {
    return this.sceneOn && this.skipping && this.fs!.running === this.sceneOwner;
  }

  /** Suspends the calling handler for `ticks` of the scene clock (the body of every blocking call). */
  private park(ticks: number): number {
    const fs = this.fs!;
    if (this.skipActive()) this.release(fs.blockToken);
    else this.waits.push({ token: fs.blockToken, due: this.clock + Math.max(0, Math.min(1_000_000, ticks)), handler: fs.running });
    return 0;
  }

  /** A blocking cue that shows nothing (bad name, dropped, skipped) must still let the handler go on. */
  private pass(): number {
    this.release(this.fs!.blockToken);
    return 0;
  }

  private wake(fs: FlowState): void {
    const w = this.waits;
    for (let i = 0; i < w.length; i++) {
      if (w[i].due > this.clock) continue;
      const token = w[i].token;
      if (!fs.parked.some((p) => p.token === token) || resumeBlocked(fs, token, 0)) w.splice(i--, 1);
    }
  }

  private run(fs: FlowState): void {
    for (let n = 0; n < MISSION_LIMITS.faultsPerStep; n++) {
      running.pool = this.textPool;
      runFlow(fs, MISSION_API, this, this.cycles, this.sim.tick, this.logHooks);
      running.pool = undefined;
      if (!fs.fault) break;
      const h = fs.running;
      const name = h >= 0 ? this.triggers[h]?.name ?? `#${h}` : '?';
      this.note(`trigger ${name} stopped: ${FAULT_NAMES[fs.fault] ?? `fault ${fs.fault}`}`);
      if (h >= 0) {
        this.enabled[h] = 0;
        if (!this.faulted.includes(name)) this.faulted.push(name);
      }
      fs.fault = Fault.None;
      fs.running = -1;
      fs.sp = 0;
      fs.handlerCycles = 0;
    }
    if (fs.dropped !== this.lastDropped) {
      this.note(`${fs.dropped - this.lastDropped} events or continuations were lost to a full queue`);
      this.lastDropped = fs.dropped;
    }
  }

  private note(text: string): void {
    if (this.log.length >= MISSION_LIMITS.log) this.log.shift();
    this.log.push({ tick: this.sim.tick, text });
    this.logSeq++;
  }

  // --- helpers for the server and dev tools --------------------------------------------------------

  /** Starts a trigger now whatever its enabled state (the dev tool). False if there is no such trigger. */
  fire(name: string): boolean {
    const h = this.triggers.findIndex((t) => t.name.toLowerCase() === name.toLowerCase());
    if (h < 0 || !this.fs) return false;
    this.note(`trigger ${this.triggers[h].name} fired by hand`);
    return this.fireHandler(h, true);
  }

  /** Sets an objective by key (the dev tool). False if there is none. */
  setObjective(key: string, state: ObjectiveState): boolean {
    const i = this.objectives.findIndex((o) => o.key.toLowerCase() === key.toLowerCase());
    if (i < 0) return false;
    this.objective(i, OBJECTIVE_STATES.indexOf(state));
    return true;
  }

  /** The faction slots (every faction of the level, the neutral slot 0 included). */
  get slots(): number[] {
    return [...this.owners.keys()];
  }

  /** Is the faction's slot immune now? */
  isImmune(slot: number): boolean {
    return this.sim.immune[this.owners.get(slot) ?? -1] === 1;
  }

  /** Switch the immunity of a faction slot, or of every faction (`slot` -1). False if there is no such faction. */
  setImmune(slot: number, on: boolean): boolean {
    return this.immune(slot, on ? 1 : 0) === 1;
  }

  // --- world calls ------------------------------------------------------------------------------

  private entityOf(obj: number): number {
    const h = this.objectHandles[obj];
    return h === undefined || h < 0 ? -1 : this.sim.world.resolve(h);
  }

  private ownerOf(slot: number): number {
    return this.owners.get(slot) ?? -1;
  }

  /** The list a number names, if it is a live one. */
  private listOf(h: number): number[] | undefined {
    if (h < LIST_BASE) return undefined;
    const k = h - LIST_BASE;
    const slot = k % MISSION_LIMITS.lists;
    return (this.listGen[slot] ?? 0) === Math.floor(k / MISSION_LIMITS.lists) ? this.lists[slot] : undefined;
  }

  private releaseList(slot: number): void {
    this.lists[slot] = undefined;
    this.listGen[slot] = ((this.listGen[slot] ?? 0) + 1) % LIST_GENERATIONS;
  }

  /** A new empty list, or -1 if the pool is full (lists whose members have all died are reclaimed first). */
  private allocList(): number {
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < MISSION_LIMITS.lists; i++) {
        if (this.lists[i]) continue;
        this.lists[i] = [];
        return LIST_BASE + (this.listGen[i] ?? 0) * MISSION_LIMITS.lists + i;
      }
      if (pass === 0) {
        for (let i = 0; i < MISSION_LIMITS.lists; i++) {
          const l = this.lists[i];
          if (l && l.length > 0 && !l.some((h) => this.sim.world.resolve(h) >= 0)) this.releaseList(i);
        }
      }
    }
    this.note('list pool full: free lists you no longer need with listFree');
    return -1;
  }

  /** The live entities an object or list number stands for, in a buffer reused by the next call. */
  private targetsOf(obj: number): number[] {
    const t = this.targets;
    t.length = 0;
    const list = this.listOf(obj);
    if (list) {
      for (const h of list) {
        const e = this.sim.world.resolve(h);
        if (e >= 0) t.push(e);
      }
    } else {
      const e = this.entityOf(obj);
      if (e >= 0) t.push(e);
    }
    return t;
  }

  /** The object number of an entity, giving it one if it has none (-1 once `runtimeObjects` are used up). */
  private objectFor(e: number): number {
    const known = this.nameOf.get(e);
    if (known !== undefined) return known;
    if (this.objectHandles.length >= this.names.objects.length + MISSION_LIMITS.runtimeObjects) return -1;
    this.objectHandles.push(this.sim.world.handle(e));
    this.nameOf.set(e, this.objectHandles.length - 1);
    return this.objectHandles.length - 1;
  }

  private marker(i: number): { x: number; y: number } | undefined {
    return this.doc.markers[i];
  }

  /** The class of this name for an owner, made from a built-in template if the owner has none yet. */
  private classFor(owner: number, name: string): Blueprint | undefined {
    const have = this.sim.blueprints.ownedBy(owner).find((b) => !b.retired && b.name === name);
    if (have) return have;
    const template = BUILT_IN.find((t) => t.name === name);
    if (!template) return undefined;
    const bp = defineClassOnce(this.sim, owner, template);
    this.created.push(bp);
    return bp;
  }

  spawn(cls: number, faction: number, marker: number, count: number): number {
    const owner = this.ownerOf(faction);
    const name = this.names.classes[cls];
    const m = this.marker(marker);
    if (owner < 0 || name === undefined || !m) return -1;
    try {
      if (!this.classFor(owner, name)) {
        this.note(`spawn: faction ${faction} has no class ${name}`);
        return -1;
      }
      const made = devSpawn(this.sim, owner, name, m.x, m.y, Math.max(0, Math.min(MISSION_LIMITS.spawnCount, count)));
      const list = this.allocList();
      const members = this.listOf(list);
      if (members) for (const e of made?.entities ?? []) members.push(this.sim.world.handle(e));
      return list;
    } catch (err) {
      this.note(`spawn failed: ${err instanceof Error ? err.message : String(err)}`);
      return -1;
    }
  }

  newList(): number {
    return this.allocList();
  }

  listAdd(list: number, other: number): number {
    const dest = this.listOf(list);
    if (!dest) return 0;
    const add = [...this.targetsOf(other)];
    let n = 0;
    for (const e of add) {
      const h = this.sim.world.handle(e);
      if (dest.length >= MISSION_LIMITS.listMembers) break;
      if (dest.includes(h)) continue;
      dest.push(h);
      n++;
    }
    return n;
  }

  listCount(list: number): number {
    return this.targetsOf(list).length;
  }

  listAt(list: number, index: number): number {
    const e = this.targetsOf(list)[index];
    return e === undefined ? -1 : this.objectFor(e);
  }

  listFree(list: number): number {
    if (!this.listOf(list)) return 0;
    this.releaseList((list - LIST_BASE) % MISSION_LIMITS.lists);
    return 1;
  }

  remove(obj: number): number {
    let n = 0;
    for (const e of [...this.targetsOf(obj)]) {
      this.nameOf.delete(e);
      this.sim.destroyEntity(e);
      n++;
    }
    return n;
  }

  give(faction: number, matter: number): number {
    const owner = this.ownerOf(faction);
    return owner < 0 ? 0 : devGive(this.sim, owner, Math.max(0, Math.min(1_000_000, matter)));
  }

  field(marker: number, amount: number): number {
    const m = this.marker(marker);
    if (!m || amount < 1) return 0;
    this.sim.spawnResourcePatch(m.x * TILE + TILE / 2, m.y * TILE + TILE / 2, Math.min(0xffff, amount));
    return 1;
  }

  weather(sky: number, intensity: number): number {
    if (sky < -1 || sky > 5 || intensity < -1 || intensity > 100) return 0;
    this.sim.weather.setDev(sky, intensity, this.sim.tick, -1);
    this.weatherChanged = true;
    return 1;
  }

  order(obj: number, type: number, marker: number): number {
    const m = this.marker(marker);
    if (!m) return 0;
    let n = 0;
    for (const e of this.targetsOf(obj)) {
      try {
        if (this.sim.issueCommand(this.sim.unit.f.owner[e], e, type, m.x, m.y, -1, false)) n++;
      } catch (err) {
        this.note(`order refused: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return n;
  }

  setOwner(obj: number, faction: number): number {
    const owner = this.ownerOf(faction);
    if (owner < 0) return 0;
    let n = 0;
    for (const e of this.targetsOf(obj)) n += this.setOwnerOne(e, faction, owner);
    return n;
  }

  private setOwnerOne(e: number, faction: number, owner: number): number {
    if (!this.sim.unit.has(e)) return 0;
    const bp = this.sim.blueprintOf(e);
    if (!bp) return 0;
    if (bp.owner === owner) return 1;
    const next = this.classFor(owner, bp.name);
    if (!next) {
      this.note(`setOwner: faction ${faction} has no class ${bp.name}`);
      return 0;
    }
    const u = this.sim.unit.f;
    u.owner[e] = owner;
    u.blueprint[e] = next.id;
    this.sim.unit.markChanged(e);
    this.sim.flows[e] = undefined;
    this.sim.tasks[e]?.clear();
    this.sim.powerDirty = true;
    return 1;
  }

  setHp(obj: number, percent: number): number {
    let n = 0;
    for (const e of this.targetsOf(obj)) {
      if (!this.sim.health.has(e) || this.sim.isSite(e)) continue;
      this.sim.health.f.hp[e] = Math.max(1, Math.floor((this.sim.stats(e).hp * Math.max(1, Math.min(100, percent))) / 100));
      this.sim.health.markChanged(e);
      n++;
    }
    return n;
  }

  setEnergy(obj: number, percent: number): number {
    let n = 0;
    for (const e of this.targetsOf(obj)) {
      if (!this.sim.energy.has(e) || this.sim.isSite(e)) continue;
      this.sim.energy.f.amount[e] = Math.floor((this.sim.stats(e).energyCapacity * Math.max(0, Math.min(100, percent))) / 100);
      this.sim.energy.markChanged(e);
      n++;
    }
    return n;
  }

  hold(obj: number, on: number): number {
    let n = 0;
    for (const e of this.targetsOf(obj)) {
      if (!this.sim.unit.has(e)) continue;
      this.sim.stunUntil[e] = on ? HOLD_UNTIL : 0;
      if (on) this.sim.halt(e);
      n++;
    }
    return n;
  }

  immune(faction: number, on: number): number {
    const value = on ? 1 : 0;
    if (faction === -1) {
      for (const owner of this.owners.values()) this.sim.immune[owner] = value;
      return 1;
    }
    const owner = this.owners.get(faction);
    if (owner === undefined) return 0;
    this.sim.immune[owner] = value;
    return 1;
  }

  immuneNow(faction: number): number {
    if (faction === -1) {
      for (const owner of this.owners.values()) if (this.sim.immune[owner] !== 1) return 0;
      return 1;
    }
    const owner = this.owners.get(faction);
    return owner !== undefined && this.sim.immune[owner] === 1 ? 1 : 0;
  }

  // --- queries ----------------------------------------------------------------------------------

  private countUnits(owner: number, cls: number, region: number, into?: number[]): number {
    const sim = this.sim;
    const name = cls >= 0 ? this.names.classes[cls] : undefined;
    if (cls >= 0 && name === undefined) return 0;
    let n = 0;
    for (const e of sim.unit.dense) {
      if (sim.isSite(e) || (owner >= 0 && sim.unit.f.owner[e] !== owner)) continue;
      if (name !== undefined && sim.blueprintOf(e)?.name !== name) continue;
      if (region >= 0 && !this.inside(region, sim.tileX(sim.pos.f.x[e]), sim.tileY(sim.pos.f.y[e]))) continue;
      n++;
      if (into && into.length < MISSION_LIMITS.listMembers) into.push(sim.world.handle(e));
    }
    return n;
  }

  find(faction: number, cls: number, region: number): number {
    const owner = faction < 0 ? -1 : this.ownerOf(faction);
    if (faction >= 0 && owner < 0) return -1;
    const list = this.allocList();
    const members = this.listOf(list);
    if (members) this.countUnits(owner, cls, region, members);
    return list;
  }

  count(faction: number, cls: number, region: number): number {
    const owner = faction < 0 ? -1 : this.ownerOf(faction);
    if (faction >= 0 && owner < 0) return 0;
    return this.countUnits(owner, cls, region);
  }

  /** 1 if the object is in the world; for a list, how many members are. */
  alive(obj: number): number {
    return this.targetsOf(obj).length;
  }

  /** 1 if the object stands in the region; for a list, how many members do. */
  inRegion(obj: number, region: number): number {
    let n = 0;
    for (const e of this.targetsOf(obj)) if (this.inside(region, this.sim.tileX(this.sim.pos.f.x[e]), this.sim.tileY(this.sim.pos.f.y[e]))) n++;
    return n;
  }

  pool(faction: number): number {
    const owner = this.ownerOf(faction);
    return owner < 0 ? 0 : this.sim.pool(owner);
  }

  time(): number {
    return this.sim.tick;
  }

  // --- mission flow -------------------------------------------------------------------------------

  objective(obj: number, state: number): number {
    const o = this.objectives[obj];
    const s = OBJECTIVE_STATES[state];
    if (!o || s === undefined) return 0;
    if (o.state === s) return 1;
    o.state = s;
    this.revision++;
    if (this.history.length < MISSION_LIMITS.history) this.history.push({ tick: this.sim.tick, key: o.key, state: s });
    this.note(`objective ${o.key}: ${s}`);
    if (s === 'done' || s === 'failed') this.doneEvents.push(obj, state);
    return 1;
  }

  win(): number {
    if (this.outcome === 'none') {
      this.outcome = 'won';
      this.note('the mission was won');
    }
    return 1;
  }

  lose(): number {
    if (this.outcome === 'none') {
      this.outcome = 'lost';
      this.note('the mission was lost');
    }
    return 1;
  }

  enable(trigger: number): number {
    if (trigger < 0 || trigger >= this.enabled.length) return 0;
    this.enabled[trigger] = 1;
    return 1;
  }

  disable(trigger: number): number {
    if (trigger < 0 || trigger >= this.enabled.length) return 0;
    this.enabled[trigger] = 0;
    return 1;
  }

  after(ticks: number, id: number): number {
    if (this.timers.length >= MISSION_LIMITS.timers * 2) return 0;
    this.timers.push(this.sim.tick + Math.max(1, Math.min(1_000_000, ticks)), id);
    return 1;
  }

  wait(ticks: number): number {
    return this.park(ticks);
  }

  // --- scenes and cues ------------------------------------------------------------------------------

  /** True while a scene holds the world: the server does not step the simulation or the bots. */
  get scenePaused(): boolean {
    return this.sceneOn && this.scenePausing;
  }

  get sceneRunning(): boolean {
    return this.sceneOn;
  }

  get sceneSkipping(): boolean {
    return this.sceneOn && this.skipping;
  }

  /** The presentation state, whole, for a client that joins (or rejoins) in the middle of it. Undefined when there is none. */
  sceneSnapshot(): SceneSnapshot | undefined {
    if (!this.sceneOn && this.live.length === 0) return undefined;
    const cues: ActiveCue[] = this.live.map((c) => ({ id: c.id, ticks: c.ticks, left: c.end === Infinity ? 0 : Math.max(0, c.end - this.clock), body: c.body }));
    return { on: this.sceneOn, pausing: this.scenePaused, cues };
  }

  /** Marks the running scene as skipping: its blocking calls return at once, it sends no more cues, its world calls still run. False if none is running. */
  skipScene(): boolean {
    if (!this.sceneOn || this.skipping) return false;
    this.skipping = true;
    for (const w of this.waits) if (w.handler === this.sceneOwner) w.due = 0;
    this.dropLive(isSceneCue);
    this.revision++;
    this.note('the scene was skipped');
    return true;
  }

  private dropLive(test: (c: LiveCue) => boolean): void {
    for (let i = this.live.length - 1; i >= 0; i--) if (test(this.live[i])) this.live.splice(i, 1);
  }

  private endScene(): void {
    this.sceneOn = false;
    this.skipping = false;
    this.sceneOwner = -1;
    this.dropLive(isSceneCue);
    this.revision++;
  }

  /** Sends a cue unless the scene is being skipped by this handler or the step's cap is spent. Returns its id, or 0 if nothing was sent. */
  private cue(body: CueBody, ticks: number): number {
    if (this.skipActive()) return 0;
    if (this.cuesThisStep >= SCENE_LIMITS.cuesPerStep) {
      this.note(`more than ${SCENE_LIMITS.cuesPerStep} cues in one step; a ${body.kind} cue was dropped`);
      return 0;
    }
    this.cuesThisStep++;
    const id = ++this.cueSeq;
    this.outbox.push({ id, ticks, body });
    const kind = body.kind;
    if (kind === 'say' || kind === 'camera' || kind === 'fade') this.dropLive((c) => c.body.kind === kind);
    else {
      let marks = 0;
      for (const c of this.live) if (isMark(c)) marks++;
      if (marks >= SCENE_LIMITS.marks) {
        const oldest = this.live.findIndex(isMark);
        if (oldest >= 0) this.live.splice(oldest, 1);
      }
    }
    this.live.push({ id, ticks, end: kind === 'camera' || kind === 'fade' ? Infinity : this.clock + ticks, body });
    return id;
  }

  cutscene(mode: number): number {
    if (this.sceneOn) {
      this.note('cutscene: a scene is already running');
      return 0;
    }
    this.sceneOn = true;
    this.scenePausing = mode !== 1;
    this.sceneOwner = this.fs!.running;
    this.sceneStart = this.clock;
    this.skipping = false;
    this.revision++;
    this.note(`scene started (${this.scenePausing ? 'world held' : 'world running'})`);
    return 1;
  }

  endCutscene(): number {
    if (!this.sceneOn) return 0;
    this.endScene();
    this.note('scene ended');
    return 1;
  }

  say(text: number): number {
    const key = this.names.strings[text];
    const line = key === undefined ? undefined : this.doc.strings[key];
    if (!line) {
      this.note(`say: there is no string number ${text}`);
      return this.pass();
    }
    const ticks = sayTicks(line.text);
    return this.cue({ kind: 'say', speaker: line.speaker, text: line.text }, ticks) ? this.park(ticks) : this.pass();
  }

  camera(marker: number, ticks: number, zoom: number): number {
    const m = this.marker(marker);
    if (!m || !this.sceneOn) {
      if (m) this.note('camera: only a scene may move the view');
      return this.pass();
    }
    const t = clampTicks(ticks);
    return this.cue({ kind: 'camera', x: m.x + 0.5, y: m.y + 0.5, zoom: clampZoom(zoom), follow: -1 }, t) ? this.park(t) : this.pass();
  }

  follow(obj: number, ticks: number, zoom: number): number {
    const e = this.entityOf(obj);
    if (e < 0 || !this.sceneOn) {
      if (e >= 0) this.note('follow: only a scene may move the view');
      return this.pass();
    }
    const t = clampTicks(ticks);
    const sim = this.sim;
    return this.cue({ kind: 'camera', x: sim.pos.f.x[e] / TILE, y: sim.pos.f.y[e] / TILE, zoom: clampZoom(zoom), follow: e }, t) ? this.park(t) : this.pass();
  }

  fade(level: number, ticks: number): number {
    const t = clampTicks(ticks);
    return this.cue({ kind: 'fade', level: Math.max(0, Math.min(100, Math.floor(level) || 0)) }, t) ? this.park(t) : this.pass();
  }

  ping(marker: number): number {
    const m = this.marker(marker);
    return m && this.cue({ kind: 'ping', x: m.x + 0.5, y: m.y + 0.5 }, SCENE_LIMITS.pingTicks) ? 1 : 0;
  }

  highlight(region: number, ticks: number): number {
    const r = this.doc.regions[region];
    const t = clampTicks(ticks || SCENE_LIMITS.markDefault, SCENE_LIMITS.markMax);
    return r && this.cue({ kind: 'highlight', x: r.x, y: r.y, w: r.w, h: r.h }, t) ? 1 : 0;
  }

  arrow(obj: number, ticks: number): number {
    const t = clampTicks(ticks || SCENE_LIMITS.markDefault, SCENE_LIMITS.markMax);
    let n = 0;
    for (const e of [...this.targetsOf(obj)]) if (this.cue({ kind: 'arrow', unit: e }, t)) n++;
    return n;
  }

  // --- text ---------------------------------------------------------------------------------------

  /** The number a name stands for (as its constant: `T_BOSS`), or NOT_FOUND (-2). */
  lookup(name: number): number {
    let tables = this.lookupTables;
    if (!tables) {
      tables = this.lookupTables = new Map();
      for (const [k, v] of this.names.constants) {
        const cut = k.indexOf('_');
        const prefix = cut > 0 ? k.slice(0, cut + 1) : '';
        let t = tables.get(prefix);
        if (!t) tables.set(prefix, (t = new Map()));
        t.set(k, v);
      }
    }
    const key = mangle(textAt(name));
    const cut = key.indexOf('_');
    // A name with a known prefix is looked for only in that prefix's table; anything else only among the built-ins.
    const found = tables.get(cut > 0 ? key.slice(0, cut + 1) : '')?.get(key);
    return found ?? tables.get('')?.get(key) ?? -2;
  }

  strEq(a: number, b: number): number {
    return textAt(a) === textAt(b) ? 1 : 0;
  }

  strLen(s: number): number {
    return textAt(s).length;
  }

  /** `length` 0 (left out) runs to the end. */
  substr(s: number, start: number, length: number): number {
    const t = textAt(s);
    const from = Math.max(0, Math.min(t.length, start));
    return this.textPool.add(t.slice(from, length > 0 ? from + length : t.length));
  }

  indexOf(s: number, needle: number): number {
    return textAt(s).indexOf(textAt(needle));
  }

  // --- drops, blasts, damage, computer players ----------------------------------------------------------

  drop(faction: number, marker: number): number {
    const owner = this.ownerOf(faction);
    const m = this.marker(marker);
    if (owner < 0 || !m || dropOf(this.sim, owner)) return 0;
    try {
      const { classes, plan } = scheduleDropAt(this.sim, owner, m.x, m.y);
      this.created.push(...classes);
      this.drops.push(plan);
      return 1;
    } catch (err) {
      this.note(`drop failed: ${err instanceof Error ? err.message : String(err)}`);
      return 0;
    }
  }

  private blastVisit(e: number): void {
    if (this.blast.length < MISSION_LIMITS.blast && this.sim.unit.has(e)) this.blast.push(e);
  }

  explode(marker: number, radius: number, damage: number): number {
    const m = this.marker(marker);
    if (!m) return 0;
    const r = Math.max(1, Math.min(MISSION_LIMITS.blastRadius, radius));
    const amount = Math.max(1, Math.min(10_000, damage));
    this.blast.length = 0;
    this.sim.spatial.forEachInRadius(m.x * TILE + TILE / 2, m.y * TILE + TILE / 2, r * TILE, this.blastFn);
    for (const e of this.blast) this.sim.damage(e, amount, 0);
    return this.blast.length;
  }

  stun(obj: number, ticks: number): number {
    const t = Math.max(1, Math.min(6000, ticks));
    let n = 0;
    for (const e of this.targetsOf(obj)) {
      if (!this.sim.unit.has(e) || this.sim.isSite(e)) continue;
      this.sim.stun(e, t);
      n++;
    }
    return n;
  }

  breakModule(obj: number, index: number): number {
    let n = 0;
    for (const e of this.targetsOf(obj)) {
      if (!this.sim.unit.has(e) || this.sim.isSite(e)) continue;
      const before = this.sim.modules.f.broken[e];
      this.sim.breakPart(e, index);
      if (this.sim.modules.f.broken[e] !== before) n++;
    }
    return n;
  }

  repair(obj: number): number {
    let n = 0;
    for (const e of this.targetsOf(obj)) {
      if (!this.sim.health.has(e) || this.sim.isSite(e)) continue;
      this.sim.health.f.hp[e] = this.sim.stats(e).hp;
      this.sim.health.markChanged(e);
      this.sim.repairModules(e, Number.MAX_SAFE_INTEGER);
      n++;
    }
    return n;
  }

  aiOn(faction: number): number {
    return this.setAi(faction, true) ? 1 : 0;
  }

  aiOff(faction: number): number {
    return this.setAi(faction, false) ? 1 : 0;
  }

  /** Lets the computer player of a faction slot play (`on`) or holds it (the server skips held controllers). False if there is no such faction. */
  setAi(slot: number, on: boolean): boolean {
    const owner = this.owners.get(slot);
    if (owner === undefined) return false;
    if (on) this.aiOffOwners.delete(owner);
    else this.aiOffOwners.add(owner);
    return true;
  }
}
