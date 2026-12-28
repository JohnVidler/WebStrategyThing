import { compileProgram, type FlowProgram } from '../flow/compile';
import type { FlowHost } from '../flow/host';
import { serialize } from '../flow/ir';
import { createFlow, enqueue, raise, resumeBlocked, runFlow, running, textAt, Fault, FAULT_NAMES, type FlowState, type RunHooks } from '../flow/run';
import type { HostApi } from '../flow/host';
import { TextPool } from '../flow/textPool';
import { parseText } from '../flow/text';
import type { Blueprint } from '../game/blueprint';
import { BUILDER_CLASS, DRONE_PRESETS, HQ_CLASS, NEUTRAL_CLASS, SCOUT_CLASS, STARTER_CLASSES, type ClassTemplate } from '../game/content';
import { devFire, devGive, devPaintTerrain, devSpawn } from '../game/dev';
import { scheduleDropAt, type DropPlan } from '../game/drop';
import { TaskType } from '../game/tasks';
import { defineClassOnce } from '../game/map';
import { TILE } from '../game/rules';
import { viewersOf } from '../game/vision';
import type { Simulation } from '../game/simulation';
import type { LevelBuild } from '../level/build';
import type { LevelDoc, LevelString } from '../level/types';
import { briefingLength } from '../level/briefingScript';
import { portraitOf } from '../level/types';
import { COMMS_MODES, CUE_EFFECTS, CUE_LIMITS, CUE_SOUNDS, UI_ACTIONS, UI_PARTS, VOICE_PAUSE_TICKS, type CommsEntry, type Cue, type SceneMode, type UiAction, type UiPart } from './cues';
import { MISSION_API, MissionEvent, missionHostFor, MISSION_CONSTANTS, type MissionCalls } from './host';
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
  /** Spawn groups (numbered from 1) and the live units one may hold. */
  groups: 8,
  groupSize: 32,
  /** The longest `aiNoAttack` hold, in ticks. */
  aiHold: 36_000,
  timers: 16,
  log: 200,
  history: 256,
  /** Repeated faults of the flow in one step (each disables one trigger). */
  faultsPerStep: 8,
  /** Points of interest shown at once, and how often they are checked against what the player sees. */
  pois: 16,
  poiInterval: 5,
  /** Highlights and arrows on the map at once. */
  overlays: 8,
  /** Produced and Damaged events raised in one step (each), objective-done events waiting, and choices waiting. */
  eventsPerStep: 16,
  doneQueue: 16,
  choices: 4,
  /** Interface events raised in one step, and reports waiting. */
  uiPerStep: 4,
  uiQueue: 8,
  /** Silent comms cues sent in one step (they are outside the 8-cue budget), and runs remembered as interrupted. */
  silentPerStep: 16,
  interrupted: 64,
  /** World-changing calls that cost a scan or a rebuild (drop, terrain, explode, fire) per step; the rest are refused and logged. */
  heavyPerStep: 8,
  explodeUnits: 128,
  patrols: 8,
  patrolInterval: 10,
  terrainRadius: 6,
  explodeRadius: 8,
  fires: 8,
  stunTicks: 600,
} as const;

const HOLD_UNTIL = 0x3fffffff;

type CommsCue = Extract<Cue, { kind: 'comms' }>;

/** A message not yet finished with: its cue (the id is given when it is sent), the run that sent it, and the wait of the `commsWait` that holds for it. */
interface CommsLine {
  readonly cue: CommsCue;
  readonly run: number;
  wait: { due: number } | undefined;
}

/** A line no later line cuts off (CRITICAL and MODAL). */
const holdsFloor = (line: CommsLine): boolean => line.cue.mode !== 'bottom';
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

/** What a mission may ask of a computer faction's AI (`AiPlayer` has it); the server registers each with `registerAi`. */
export interface AiControl {
  active: boolean;
  setPace(pace: number): void;
  attackAt(x: number, y: number): void;
  /** No attack wave leaves before this tick (it never brings one closer). */
  holdAttacks(until: number): void;
}

export type MissionOutcome = 'none' | 'won' | 'lost';

/** The successor `next(END)` records: the campaign finishes after this level (a level id is never empty). */
export const NEXT_END = '';

/** The campaign a level is played in, for `next`: its levels' ids in order (campaign.json `maps`) and this level's own id. */
export interface MissionCampaign {
  readonly level: string;
  readonly levels: readonly string[];
}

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
  /** The campaign this level belongs to, if it is played in one (see `next`). */
  readonly campaign: MissionCampaign | undefined;
  /** The level the script chose to go to after a win: a level id, `NEXT_END`, or undefined for the campaign's own order. */
  successor: string | undefined;
  readonly objectives: ObjectiveInfo[];
  /** Counts changes of the objective list, so a server knows when to resend it. */
  revision = 0;
  readonly history: { tick: number; key: string; state: ObjectiveState }[] = [];
  /** The mission log: the last `MISSION_LIMITS.log` entries (problems, faults, objectives, scenes, points of interest, and, while `recording`, triggers started and calls run). */
  readonly log: MissionLogEntry[] = [];
  /** Entries ever made; the entry `log[i]` is number `logSeq - log.length + i`. A server sends the entries it has not sent yet. */
  logSeq = 0;
  /** Also log every trigger start and call (a dev-tools server switches it on; it builds strings, so it stays off otherwise). */
  recording = false;
  /** Joined and cut text lives here, so it can sit in variables (see `TextPool`). */
  private readonly textPool = new TextPool();
  /** The level's constants split by prefix (`T_`, `R_`, ...; none for the built-ins), so `lookup` goes straight to one small table. */
  private lookupTables: Map<string, Map<string, number>> | undefined;
  /** Classes made for a faction by the mission since the server last looked: tell the clients, then empty it. */
  readonly created: Blueprint[] = [];
  /** The mission forced the weather since the server last looked: tell the clients, then clear it. */
  weatherChanged = false;
  /** Steps taken: the scene clock `wait` counts in. */
  clock = 0;
  /** Triggers that faulted, by name. */
  readonly faulted: string[] = [];
  /** Pods the mission dropped since the server last looked: tell the owner (and announce the classes), then empty it. */
  readonly drops: DropPlan[] = [];
  /** Ground the mission reshaped since the server last looked, as flat [cell, elevation] lists (what `terrainPatch` carries): send each to the clients, then empty it. */
  readonly terrainPatches: number[][] = [];
  /** The scene on now (`cutscene()` ... `endCutscene()`), or none. */
  scene: SceneMode | undefined;
  /** Counts changes of the scene (started, ended, mode, skip), so a server knows when to resend `missionState`. */
  sceneRevision = 0;
  /** Cues made since the server last looked: send each to the clients, then empty it. */
  readonly cues: Cue[] = [];
  /** The scene is being skipped: its waits end at once and its cues are not made, but its world calls still run. */
  skipping = false;
  /** Points of interest on the map now (tile coordinates of the centre). `revision` is bumped when the list changes, so a server resends `missionState`. */
  readonly pois: { id: number; x: number; y: number }[] = [];
  /** The mission's messages so far (`CUE_LIMITS.commsLog` of them at most), for a client that joins. */
  readonly commsLog: CommsEntry[] = [];
  /** Highlighted regions and arrows on units now. A region has its tile rectangle; an arrow has `unit` (the entity index the client knows it by) and, for a fixed arrow (dev tool), a spot. `revision` is bumped when the list changes. */
  readonly overlays: { id: number; kind: 'region' | 'arrow' | 'ui'; x: number; y: number; w: number; h: number; unit: number; handle: number; ui?: UiPart }[] = [];
  /** Whether the match has fog of war; the server keeps it current. With no fog nothing is hidden, so a point of interest is never "seen" and stays until cleared. */
  fog: boolean;

  private readonly owners: ReadonlyMap<number, number>;
  private readonly slotOf = new Map<number, number>();
  private readonly ai = new Map<number, AiControl>();
  /** Heavy world calls made in this step. */
  private heavy = 0;
  private heavyNoted = false;
  /** Patrols: the unit's handle, its two markers and the one it heads for next; checked every `patrolInterval` ticks. */
  private readonly patrols: { handle: number; a: number; b: number; toB: boolean }[] = [];
  private readonly blast = new Int32Array(MISSION_LIMITS.explodeUnits);
  private blastLen = 0;
  private readonly blastFn = (e: number): void => this.blastVisit(e);
  /** Spawn groups by number (1 to `groups`): the handles of the units `spawn(..., group)` made. Dead ones are pruned when the group is used. */
  private readonly groups: number[][] = [];
  /** The human's owner id while U_HQ and U_BUILDER are still to be bound (-1: nothing to do). */
  private starterOwner = -1;
  private readonly objectHandles: number[] = [];
  private readonly nameOf = new Map<number, number>();
  /** Object numbers whose name players see (`showName`). */
  private readonly shown = new Set<number>();
  private readonly classIndex = new Map<string, number>();
  private started = false;
  private readonly waits: { token: number; due: number; handler: number }[] = [];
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
  private lastTick = -1;
  private sceneOwner = -1;
  private sceneStart = 0;
  private cueSeq = 0;
  private cuesMade = 0;
  /** What a client that joins mid-scene needs: the line on show, where the camera is, and whether the screen is black. */
  private lastSay: { cue: Extract<Cue, { kind: 'say' }>; end: number } | undefined;
  /** Comms: the message that has the floor (`sent` false: the tick's cues were used up, so it goes out on the next), and those waiting. */
  private commsShown: { line: CommsLine; cue: CommsCue; end: number; sent: boolean; entry?: CommsEntry } | undefined;
  private readonly commsPending: CommsLine[] = [];
  /** Runs cut off: their later BOTTOM lines are not spoken. */
  private readonly interrupted: number[] = [];
  private silentMade = 0;
  /** Each dev-tool message is a run of its own, numbered downwards so it never meets a script's. */
  private devRuns = 0;
  private lastCamera: Extract<Cue, { kind: 'camera' | 'follow' }> | undefined;
  /** The unit the camera is following (its handle, its last tile position and zoom, and the wait of the trigger that asked), if any. */
  private following: { handle: number; x: number; y: number; zoom: number; wait: { due: number } | undefined } | undefined;
  private fadeBlack = false;
  /** The choice prompt on screen (a joining client gets it again) and the owners whose pod landing was already raised. */
  private pendingChoice: Extract<Cue, { kind: 'choice' }> | undefined;
  private readonly landedSeen: number[] = [];
  // The event being raised, for `accept`.
  private f0 = 0;
  private f1 = 0;
  private f2 = 0;
  private f3 = 0;
  /** Tile of the building a Built event is about. */
  private bx = 0;
  private by = 0;
  /** Objectives that became DONE and choices the player made, raised at the next step. */
  private readonly doneQueue: number[] = [];
  private readonly choiceQueue: number[] = [];
  /** Interface reports waiting, as [action, part, unit] triples. */
  private readonly uiQueue: number[] = [];
  private readonly acceptFn = (h: number): boolean => this.accept(h);
  private readonly visitFn = (e: number): void => this.visit(e);
  private readonly cycles: number;
  private readonly api: HostApi<MissionCalls>;
  private readonly hooks: RunHooks = {
    start: (h, args) => {
      if (!this.recording) return;
      const t = this.program!.handlers[h];
      if (t.event.id === MissionEvent.Every) return; // a repeating timer would fill the log
      this.note(`trigger ${this.triggers[h]?.name ?? `#${h}`} started (${t.event.name}${args.length && args[0] ? ` ${args[0]}` : ''})`);
    },
  };

  constructor(doc: LevelDoc, build: LevelBuild, options: { cyclesPerTick?: number; campaign?: MissionCampaign } = {}) {
    this.campaign = options.campaign;
    this.sim = build.sim;
    this.doc = doc;
    this.fog = doc.fog ?? true;
    this.owners = build.owners;
    this.cycles = options.cyclesPerTick ?? MISSION_CYCLES_PER_TICK;
    // Calls that change things are logged (name and arguments) while recording; queries are not.
    this.api = MISSION_API.map((b) =>
      b.kind === 'action'
        ? {
            ...b,
            fn: (c: MissionCalls, a: Int32Array) => {
              if (this.recording) {
                let text = '';
                for (let i = 0; i < b.argc && i < a.length; i++) text += (i ? ', ' : '') + a[i];
                this.note(`call ${b.name}(${text})`);
              }
              return b.fn(c, a);
            },
          }
        : b,
    );
    for (const [slot, owner] of build.owners) this.slotOf.set(owner, slot);
    const read = readMissionScript(doc.triggers);
    this.mission = read.mission;
    this.problems.push(...read.problems);
    this.names = levelNames(doc, this.mission, MISSION_CONSTANTS, options.campaign?.levels);
    this.problems.push(...this.names.problems);
    this.host = missionHostFor(this.names.constants);
    this.names.classes.forEach((c, i) => this.classIndex.set(c, i));
    this.objectives = this.mission.objectives.map((d) => ({ key: d.key, text: d.text, state: d.state }));
    this.names.objects.forEach((n, i) => {
      const e = build.named.get(n);
      this.objectHandles.push(e === undefined ? -1 : this.sim.world.handle(e));
      if (e !== undefined) this.nameOf.set(e, i);
      if (doc.objects.some((o) => o.type === 'unit' && o.name === n && o.showName)) this.shown.add(i);
    });
    const human = doc.factions.find((f) => f.kind === 'player');
    if (human && (this.names.hq >= 0 || this.names.builder >= 0)) this.starterOwner = build.owners.get(human.slot) ?? -1;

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
    this.sim.trackDamage = !!program?.byEvent[MissionEvent.Damaged];
    const n = program?.handlers.length ?? 0;
    if (n > this.mission.triggers.length) this.problems.push(`The script has ${n} triggers but ${this.mission.triggers.length} are described; the rest are called triggerN and armed.`);
    if (n < this.mission.triggers.length) this.problems.push(`${this.mission.triggers.length} triggers are described but the script has ${n}; the extra ones are ignored.`);
    const triggers: TriggerMeta[] = [];
    for (let i = 0; i < n; i++) triggers.push(this.mission.triggers[i] ?? { name: `trigger${i + 1}`, enabled: true, once: false });
    this.triggers = triggers;
    this.enabled = new Uint8Array(n);
    this.everyDue = new Int32Array(n);
    this.heldActive = new Uint8Array(n);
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

  /** One mission step: the scene clock advances, due waits resume, this tick's events are raised, and the flow runs. */
  step(): void {
    this.clock++;
    this.cuesMade = 0;
    this.silentMade = 0;
    this.heavy = 0;
    this.heavyNoted = false;
    if (this.scene && this.clock - this.sceneStart > CUE_LIMITS.sceneTicks) {
      this.note('the scene ran too long and was ended');
      this.endScene();
    }
    this.releaseComms();
    this.checkFollow();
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
    // While a scene holds the world still the tick does not move: nothing of the world's own is due, so only waits and calls run.
    if (tick !== this.lastTick) {
      this.lastTick = tick;
      this.raiseEvery(tick);
      this.raiseTimers(tick);
      this.scanRegions(tick);
      this.raiseDeaths();
      this.raiseBuilt();
      if (this.starterOwner >= 0) this.bindStarters();
      this.raiseLanded();
      this.raiseProduced();
      this.raiseDamaged();
      if (tick % MISSION_LIMITS.heldInterval === 0) this.checkHeld();
      if (this.pois.length && tick % MISSION_LIMITS.poiInterval === 0) this.checkPois();
      if (this.overlays.length && tick % MISSION_LIMITS.poiInterval === 0) this.checkOverlays();
      if (this.patrols.length && tick % MISSION_LIMITS.patrolInterval === 0) this.stepPatrols();
    }
    this.raiseQueued();
    this.run(fs);
  }

  /** Objectives that became DONE and choices the player made since the last step. */
  private raiseQueued(): void {
    const done = this.doneQueue;
    if (done.length) {
      for (let i = 0; i < done.length; i++) {
        this.f0 = done[i];
        this.raiseEvent(MissionEvent.ObjectiveDone, done[i], 0, 0, 0);
      }
      done.length = 0;
    }
    const choices = this.choiceQueue;
    if (choices.length) {
      for (let i = 0; i < choices.length; i++) {
        this.f0 = choices[i];
        this.raiseEvent(MissionEvent.PlayerChoice, choices[i], 0, 0, 0);
      }
      choices.length = 0;
    }
    const ui = this.uiQueue;
    if (ui.length) {
      const n = Math.min(ui.length, MISSION_LIMITS.uiPerStep * 3);
      for (let i = 0; i < n; i += 3) {
        this.f0 = ui[i];
        this.f1 = ui[i + 1];
        this.f2 = ui[i + 2];
        this.raiseEvent(MissionEvent.Interface, this.f0, this.f1, this.f2, 0);
      }
      ui.splice(0, n);
    }
  }

  /**
   * The player's client says they used the interface: the Interface event is raised at the next step. A hint only, as a client can claim
   * anything. A `unit` (an entity index) that `owner` does not own makes the whole report ignored. False when ignored or dropped.
   */
  uiUsed(owner: number, action: UiAction, part?: UiPart, unit?: number): boolean {
    if (!this.program?.byEvent[MissionEvent.Interface] || this.uiQueue.length >= MISSION_LIMITS.uiQueue * 3) return false;
    const a = UI_ACTIONS.indexOf(action);
    const p = part === undefined ? -1 : UI_PARTS.indexOf(part);
    if (a < 0 || (part !== undefined && p < 0)) return false;
    let named = -1;
    if (unit !== undefined) {
      const sim = this.sim;
      if (!Number.isInteger(unit) || unit < 0 || unit >= sim.world.capacity || !sim.unit.has(unit) || sim.unit.f.owner[unit] !== owner) return false;
      const n = this.nameOf.get(unit);
      // Entity numbers are reused: the name counts only while it still belongs to this unit.
      if (n !== undefined && this.objectHandles[n] === sim.world.handle(unit)) named = n;
    }
    this.uiQueue.push(a, p, named);
    return true;
  }

  /** The player chose option `n` (1 to 99): the PlayerChoice event is raised at the next step. False when the match has no such trigger or too many choices are waiting. */
  choose(n: number): boolean {
    if (!this.program?.byEvent[MissionEvent.PlayerChoice] || !Number.isInteger(n) || n < 1 || n > 99 || this.choiceQueue.length >= MISSION_LIMITS.choices) return false;
    this.choiceQueue.push(n);
    this.note(`the player chose ${n}`);
    if (this.pendingChoice) {
      this.pendingChoice = undefined;
      this.cues.push({ kind: 'choice', id: ++this.cueSeq, ticks: 0, prompt: '', options: [] });
    }
    return true;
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

  private raiseEvent(id: number, a0: number, a1: number, a2: number, a3: number): void {
    if (this.program!.byEvent[id]) raise(this.fs!, id, a0, a1, a2, a3, this.acceptFn);
  }

  /** The filter `raise` applies: the trigger must be armed and its settings must match the event being raised. A `once` trigger disarms as it is taken. */
  private accept(h: number): boolean {
    if (this.enabled[h] !== 1) return false;
    const s = this.settings[h];
    let ok = true;
    switch (this.program!.handlers[h].event.id) {
      case MissionEvent.Entered:
      case MissionEvent.Left:
        ok = s[0] === this.f0 && (s[1] < 0 || s[1] === this.f1) && (s[2] < 0 || s[2] === this.f2);
        break;
      case MissionEvent.Destroyed:
        ok = (s[0] < 0 || s[0] === this.f0) && (s[1] < 0 || s[1] === this.f1) && (s[2] < 0 || s[2] === this.f2);
        break;
      case MissionEvent.Built:
        ok = (s[0] < 0 || s[0] === this.f1) && (s[1] < 0 || s[1] === this.f2) && (s[2] !== 0 || this.f3 === 0) && (s[3] < 0 || this.inside(s[3], this.bx, this.by));
        break;
      case MissionEvent.Landed:
        ok = s[0] < 0 || s[0] === this.f0;
        break;
      case MissionEvent.Produced:
        ok = (s[0] < 0 || s[0] === this.f1) && (s[1] < 0 || s[1] === this.f2);
        break;
      case MissionEvent.Damaged:
        ok = (s[0] < 0 || s[0] === this.f0) && (s[1] < 0 || s[1] === this.f1) && (s[2] < 0 || s[2] === this.f2) && this.f3 >= s[3];
        break;
      case MissionEvent.ObjectiveDone:
        ok = s[0] < 0 || s[0] === this.f0;
        break;
      case MissionEvent.Interface:
        ok = (s[0] < 0 || s[0] === this.f0) && (s[1] < 0 || s[1] === this.f1) && (s[2] < 0 || s[2] === this.f2);
        break;
      case MissionEvent.PlayerChoice:
      case MissionEvent.Seen:
        ok = s[0] < 0 || s[0] === this.f0;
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
    this.f2 = unit;
    this.raiseEvent(id, unit, slot, 0, 0);
  }

  // --- deaths, buildings, thresholds --------------------------------------------------------------

  private raiseDeaths(): void {
    const d = this.sim.deaths;
    for (let i = 0; i < d.length; i += 3) {
      const e = d[i];
      const u = this.nameOf.get(e) ?? -1;
      if (u >= 0) this.nameOf.delete(e);
      if (this.shown.has(u)) this.revision++;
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
    const starter = this.sim.starterSites;
    if (!this.program!.byEvent[MissionEvent.Built]) {
      if (starter.size) for (let i = 0; i < b.length; i += 3) starter.delete(b[i]);
      return;
    }
    for (let i = 0; i < b.length; i += 3) {
      this.f3 = starter.delete(b[i]) ? 1 : 0;
      const slot = this.slotOf.get(b[i + 1]) ?? -1;
      this.f1 = this.classIndex.get(this.sim.blueprints.get(b[i + 2])?.name ?? '') ?? -2;
      this.f2 = slot;
      const e = b[i];
      this.bx = this.sim.unit.has(e) ? this.sim.tileX(this.sim.pos.f.x[e]) : -1;
      this.by = this.sim.unit.has(e) ? this.sim.tileY(this.sim.pos.f.y[e]) : -1;
      this.raiseEvent(MissionEvent.Built, slot, 0, 0, 0);
    }
  }

  /**
   * Gives U_HQ and U_BUILDER to the human's headquarters and Builder. With a drop it waits for the pod to land (the
   * Builder walks out of it a few ticks later); with a ready-made base one look is enough. Runs only while something
   * is unbound, so it costs nothing afterwards.
   */
  private bindStarters(): void {
    const sim = this.sim;
    const plan = sim.drops.find((d) => d.owner === this.starterOwner);
    if (plan && !plan.landed) return;
    const names = this.names;
    const wantHq = names.hq >= 0 && this.objectHandles[names.hq] < 0;
    const wantBuilder = names.builder >= 0 && this.objectHandles[names.builder] < 0;
    if (wantHq || wantBuilder) {
      for (const e of sim.unit.dense) {
        if (sim.unit.f.owner[e] !== this.starterOwner || sim.isSite(e)) continue;
        const name = sim.blueprintOf(e)?.name;
        if (wantHq && name === HQ_CLASS.name && this.objectHandles[names.hq] < 0) this.bind(names.hq, e);
        else if (wantBuilder && name === BUILDER_CLASS.name && this.objectHandles[names.builder] < 0) this.bind(names.builder, e);
      }
    }
    if (!plan || plan.deployed) this.starterOwner = -1;
  }

  private bind(object: number, e: number): void {
    this.objectHandles[object] = this.sim.world.handle(e);
    this.nameOf.set(e, object);
  }

  /** Raises Landed once for each drop whose pod has come down. */
  private raiseLanded(): void {
    if (!this.sim.drops.length || !this.program!.byEvent[MissionEvent.Landed]) return;
    for (const plan of this.sim.drops) {
      if (!plan.landed || this.landedSeen.includes(plan.owner) || this.landedSeen.length >= MISSION_LIMITS.eventsPerStep * 4) continue;
      this.landedSeen.push(plan.owner);
      const slot = this.slotOf.get(plan.owner) ?? -1;
      this.f0 = slot;
      this.raiseEvent(MissionEvent.Landed, slot, 0, 0, 0);
    }
  }

  private raiseProduced(): void {
    const b = this.sim.produced;
    if (!b.length || !this.program!.byEvent[MissionEvent.Produced]) return;
    const n = Math.min(b.length, MISSION_LIMITS.eventsPerStep * 3);
    for (let i = 0; i < n; i += 3) {
      const slot = this.slotOf.get(b[i + 1]) ?? -1;
      this.f1 = this.classIndex.get(this.sim.blueprints.get(b[i + 2])?.name ?? '') ?? -2;
      this.f2 = slot;
      this.raiseEvent(MissionEvent.Produced, slot, this.f1, 0, 0);
    }
    if (b.length > n) this.note(`${(b.length - n) / 3} Produced events over the limit were skipped`);
  }

  private raiseDamaged(): void {
    const d = this.sim.damageSeen;
    if (!d.length) return;
    const n = Math.min(d.length, MISSION_LIMITS.eventsPerStep * 3);
    const sim = this.sim;
    for (let i = 0; i < n; i += 3) {
      const e = d[i];
      if (!sim.unit.has(e)) continue;
      const slot = this.slotOf.get(sim.unit.f.owner[e]) ?? -1;
      const u = this.nameOf.get(e) ?? -1;
      this.f0 = u;
      this.f1 = this.classIndex.get(sim.blueprintOf(e)?.name ?? '') ?? -2;
      this.f2 = slot;
      this.f3 = d[i + 2];
      this.raiseEvent(MissionEvent.Damaged, u, slot, d[i + 2], 0);
    }
    if (d.length > n) this.note(`${(d.length - n) / 3} Damaged events over the limit were skipped`);
  }

  private checkHeld(): void {
    for (const h of this.heldList) {
      const s = this.settings[h]; // faction, what, atLeast, class
      const owner = this.owners.get(s[0]);
      if (owner === undefined) continue;
      const value = s[1] === 0 ? this.sim.pool(owner) : s[1] === 2 ? (this.sim.harvested[owner] ?? 0) : this.countUnits(owner, s[3], -1);
      const reached = value >= s[2] ? 1 : 0;
      if (reached === 1 && this.heldActive[h] === 0) this.fireHandler(h);
      this.heldActive[h] = reached;
    }
  }

  // --- running ----------------------------------------------------------------------------------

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
      runFlow(fs, this.api, this, this.cycles, this.sim.tick, this.hooks);
      running.pool = undefined;
      if (!fs.fault) break;
      const h = fs.running;
      const name = h >= 0 ? this.triggers[h]?.name ?? `#${h}` : '?';
      this.note(`trigger ${name} stopped: ${FAULT_NAMES[fs.fault] ?? `fault ${fs.fault}`}`);
      if (h >= 0) {
        if (h === this.sceneOwner) this.endScene();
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

  /** The living units and buildings whose name players see. `revision` is bumped when one is gone. */
  shownNames(): { unit: number; name: string }[] {
    const out: { unit: number; name: string }[] = [];
    for (const i of this.shown) {
      const e = this.entityOf(i);
      if (e >= 0) out.push({ unit: e, name: this.names.objects[i].replaceAll('_', ' ') });
    }
    return out;
  }

  private entityOf(obj: number): number {
    const h = this.objectHandles[obj];
    return h === undefined || h < 0 ? -1 : this.sim.world.resolve(h);
  }

  private ownerOf(slot: number): number {
    return this.owners.get(slot) ?? -1;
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

  spawn(cls: number, faction: number, marker: number, count: number, group = 0): number {
    const owner = this.ownerOf(faction);
    const name = this.names.classes[cls];
    const m = this.marker(marker);
    if (owner < 0 || name === undefined || !m) return 0;
    let list: number[] | undefined;
    let n = Math.max(0, Math.min(MISSION_LIMITS.spawnCount, count));
    if (group !== 0) {
      list = this.liveGroup(group);
      if (!list) {
        this.note(`spawn: no group number ${group} (1 to ${MISSION_LIMITS.groups})`);
        return 0;
      }
      n = Math.min(n, MISSION_LIMITS.groupSize - list.length);
      if (n < count && n < MISSION_LIMITS.spawnCount) this.note(`spawn: group ${group} holds at most ${MISSION_LIMITS.groupSize}; made ${n}`);
    }
    try {
      if (!this.classFor(owner, name)) {
        this.note(`spawn: faction ${faction} has no class ${name}`);
        return 0;
      }
      const made = devSpawn(this.sim, owner, name, m.x, m.y, n);
      if (list && made) for (const e of made.entities) list.push(this.sim.world.handle(e));
      return made?.entities.length ?? 0;
    } catch (err) {
      this.note(`spawn failed: ${err instanceof Error ? err.message : String(err)}`);
      return 0;
    }
  }

  /** The live handles of a spawn group (1 to `groups`), dead ones pruned in place; undefined for a number out of range. */
  private liveGroup(group: number): number[] | undefined {
    if (!Number.isInteger(group) || group < 1 || group > MISSION_LIMITS.groups) return undefined;
    const list = (this.groups[group] ??= []);
    let k = 0;
    for (let i = 0; i < list.length; i++) if (this.sim.world.resolve(list[i]) >= 0) list[k++] = list[i];
    list.length = k;
    return list;
  }

  orderGroup(group: number, type: number, marker: number): number {
    const list = this.liveGroup(group);
    const m = this.marker(marker);
    if (!list || !m) return 0;
    let ok = 0;
    for (const h of list) ok += this.orderEntity(this.sim.world.resolve(h), type, m);
    return ok;
  }

  holdGroup(group: number, on: number): number {
    const list = this.liveGroup(group);
    if (!list) return 0;
    let n = 0;
    for (const h of list) n += this.holdEntity(this.sim.world.resolve(h), on);
    return n;
  }

  removeGroup(group: number): number {
    const list = this.liveGroup(group);
    if (!list) return 0;
    const n = list.length;
    for (const h of list) {
      const e = this.sim.world.resolve(h);
      if (e < 0) continue;
      this.nameOf.delete(e);
      this.sim.destroyEntity(e);
    }
    list.length = 0;
    return n;
  }

  groupSize(group: number): number {
    return this.liveGroup(group)?.length ?? 0;
  }

  groupIn(group: number, region: number): number {
    const list = this.liveGroup(group);
    if (!list) return 0;
    let n = 0;
    for (const h of list) {
      const e = this.sim.world.resolve(h);
      if (e >= 0 && this.inside(region, this.sim.tileX(this.sim.pos.f.x[e]), this.sim.tileY(this.sim.pos.f.y[e]))) n++;
    }
    return n;
  }

  remove(obj: number): number {
    const e = this.entityOf(obj);
    if (e < 0) return 0;
    this.nameOf.delete(e);
    this.sim.destroyEntity(e);
    if (this.shown.has(obj)) this.revision++;
    return 1;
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
    const e = this.entityOf(obj);
    const m = this.marker(marker);
    if (e < 0 || !m) return 0;
    return this.orderEntity(e, type, m);
  }

  private orderEntity(e: number, type: number, m: { x: number; y: number }): number {
    if (e < 0 || !this.sim.unit.has(e)) return 0;
    try {
      if (!this.sim.blueprintOf(e)?.program && !this.sim.stats(e).structure) this.note(`order: ${this.sim.blueprintOf(e)?.name ?? 'the unit'} has no program, so it will not act on the order`);
      return this.sim.issueCommand(this.sim.unit.f.owner[e], e, type, m.x, m.y, -1, false) ? 1 : 0;
    } catch (err) {
      this.note(`order refused: ${err instanceof Error ? err.message : String(err)}`);
      return 0;
    }
  }

  setOwner(obj: number, faction: number): number {
    const e = this.entityOf(obj);
    const owner = this.ownerOf(faction);
    if (e < 0 || owner < 0 || !this.sim.unit.has(e)) return 0;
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
    const e = this.entityOf(obj);
    if (e < 0 || !this.sim.health.has(e) || this.sim.isSite(e)) return 0;
    this.sim.health.f.hp[e] = Math.max(1, Math.floor((this.sim.stats(e).hp * Math.max(1, Math.min(100, percent))) / 100));
    this.sim.health.markChanged(e);
    return 1;
  }

  setEnergy(obj: number, percent: number): number {
    const e = this.entityOf(obj);
    if (e < 0 || !this.sim.energy.has(e) || this.sim.isSite(e)) return 0;
    this.sim.energy.f.amount[e] = Math.floor((this.sim.stats(e).energyCapacity * Math.max(0, Math.min(100, percent))) / 100);
    this.sim.energy.markChanged(e);
    return 1;
  }

  hold(obj: number, on: number): number {
    return this.holdEntity(this.entityOf(obj), on);
  }

  private holdEntity(e: number, on: number): number {
    if (e < 0 || !this.sim.unit.has(e)) return 0;
    this.sim.stunUntil[e] = on ? HOLD_UNTIL : 0;
    if (on) this.sim.halt(e);
    return 1;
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

  private countUnits(owner: number, cls: number, region: number): number {
    const sim = this.sim;
    const name = cls >= 0 ? this.names.classes[cls] : undefined;
    if (cls >= 0 && name === undefined) return 0;
    let n = 0;
    for (const e of sim.unit.dense) {
      if (sim.isSite(e) || (owner >= 0 && sim.unit.f.owner[e] !== owner)) continue;
      if (name !== undefined && sim.blueprintOf(e)?.name !== name) continue;
      if (region >= 0 && !this.inside(region, sim.tileX(sim.pos.f.x[e]), sim.tileY(sim.pos.f.y[e]))) continue;
      n++;
    }
    return n;
  }

  count(faction: number, cls: number, region: number): number {
    const owner = faction < 0 ? -1 : this.ownerOf(faction);
    if (faction >= 0 && owner < 0) return 0;
    return this.countUnits(owner, cls, region);
  }

  alive(obj: number): number {
    return this.entityOf(obj) >= 0 ? 1 : 0;
  }

  inRegion(obj: number, region: number): number {
    const e = this.entityOf(obj);
    return e >= 0 && this.inside(region, this.sim.tileX(this.sim.pos.f.x[e]), this.sim.tileY(this.sim.pos.f.y[e])) ? 1 : 0;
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

  pool(faction: number): number {
    const owner = this.ownerOf(faction);
    return owner < 0 ? 0 : this.sim.pool(owner);
  }

  time(): number {
    return this.sim.tick;
  }

  objectiveState(obj: number): number {
    const o = this.objectives[obj];
    return o ? OBJECTIVE_STATES.indexOf(o.state) : -1;
  }

  /** The level's `survive` clock: the ticks left and whether running out loses (the defeat rule; else the victory rule). Undefined: no such rule. */
  clockLeft(): { ticks: number; limit: boolean } | undefined {
    const { victory, defeat } = this.doc;
    const rule = defeat.type === 'survive' ? defeat : victory.type === 'survive' ? victory : undefined;
    return rule ? { ticks: Math.max(0, rule.seconds * 10 - this.sim.tick), limit: rule === defeat } : undefined;
  }

  timeLeft(): number {
    return this.clockLeft()?.ticks ?? -1;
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
    if (s === 'done' && this.doneQueue.length < MISSION_LIMITS.doneQueue) this.doneQueue.push(obj);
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

  /** `next(L_X)`, `next(END)` or `next(DEFAULT)`: the last call before the win decides where the campaign goes. */
  next(level: number): number {
    const c = this.campaign;
    if (level === -1 || level === -2) {
      this.note(level === -1 ? 'next: the campaign\'s own order' : 'next: the campaign ends after this level');
      if (c) this.successor = level === -1 ? undefined : NEXT_END;
      return 1;
    }
    const id = c?.levels[level];
    if (id === undefined && c) {
      this.note(`next: no level number ${level} in the campaign`);
      return 0;
    }
    if (!c) {
      this.note(`next: level number ${level} (not in a campaign, so nothing changes)`);
      return 1;
    }
    if (id === c.level) {
      this.note(`next: ${id} is this level; refused`);
      return 0;
    }
    this.successor = id;
    this.note(`next: the campaign goes to ${id}`);
    return 1;
  }

  /** Dev tools: set the successor by level id (`NEXT_END`, or undefined for the campaign's own order). False when the level is not one of the campaign's other levels, or there is no campaign. */
  setSuccessor(id: string | undefined): boolean {
    const c = this.campaign;
    if (!c || (id !== undefined && id !== NEXT_END && (id === c.level || !c.levels.includes(id)))) return false;
    this.successor = id;
    this.note(id === undefined ? 'next: the campaign\'s own order (dev)' : id === NEXT_END ? 'next: the campaign ends after this level (dev)' : `next: the campaign goes to ${id} (dev)`);
    return true;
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
    return this.block(Math.max(0, Math.min(1_000_000, ticks)));
  }

  /** The blocking calls' common part: the running handler resumes after `ticks` of the scene clock, or at once if its scene is being skipped. Always returns 0. */
  private block(ticks: number): number {
    const fs = this.fs!;
    const token = fs.blockToken;
    const handler = fs.running;
    if (this.skipping && handler === this.sceneOwner) ticks = 0;
    this.waits.push({ token, due: this.clock + ticks, handler });
    // A skipped wait is resumed now (this step) rather than at the next wake.
    if (ticks === 0 && this.skipping && resumeBlocked(fs, token, 0)) this.waits.pop();
    return 0;
  }

  // --- scenes -------------------------------------------------------------------------------------

  /** Is the world held still by a scene? (`Match` skips the bots and the simulation while this is true.) */
  get scenePaused(): boolean {
    return this.scene === 'paused';
  }

  private endScene(): void {
    if (!this.scene) return;
    this.scene = undefined;
    this.skipping = false;
    this.sceneOwner = -1;
    this.lastSay = undefined;
    this.lastCamera = undefined;
    this.following = undefined;
    this.fadeBlack = false;
    this.sceneRevision++;
    this.note('the scene ended');
  }

  cutscene(mode: number): number {
    const m: SceneMode = mode === 1 ? 'running' : 'paused';
    if (this.scene === m) return 1;
    if (!this.scene) {
      this.sceneOwner = this.fs?.running ?? -1;
      this.sceneStart = this.clock;
      this.skipping = false;
      this.note(`a ${m === 'paused' ? 'pausing ' : ''}scene began`);
    }
    this.scene = m;
    this.sceneRevision++;
    return 1;
  }

  endCutscene(): number {
    if (!this.scene) return 0;
    this.endScene();
    return 1;
  }

  /** The player (or a dev tool) skips the scene: its waits end now and its cues stop. False if no scene is on. */
  skipScene(): boolean {
    if (!this.scene || this.skipping) return !!this.scene;
    this.skipping = true;
    for (const w of this.waits) if (w.handler === this.sceneOwner) w.due = 0;
    this.lastSay = undefined;
    // What was waiting is not spoken (it stays readable); the line already on show stays.
    if (this.commsShown && !this.commsShown.sent) {
      this.silence(this.commsShown.line);
      this.commsShown = undefined;
    }
    for (const line of this.commsPending.splice(0)) this.silence(line);
    this.sceneRevision++;
    this.note('the scene was skipped');
    return true;
  }

  /** Ends the scene at once without running the rest of it (the dev tool): the trigger that made it carries on from where it waits. */
  forceEndScene(): boolean {
    if (!this.scene) return false;
    this.skipScene();
    this.endScene();
    return true;
  }

  private cue(c: Cue): boolean {
    if (this.skipping) return false;
    if (this.cuesMade++ >= CUE_LIMITS.perTick) {
      if (this.cuesMade === CUE_LIMITS.perTick + 1) this.note('too many cues in one tick; the rest were dropped');
      return false;
    }
    this.cues.push(c);
    return true;
  }

  private remember(entry: CommsEntry): CommsEntry {
    if (this.commsLog.length >= CUE_LIMITS.commsLog) this.commsLog.shift();
    this.commsLog.push(entry);
    return entry;
  }

  private cueTicks(ticks: number): number {
    return Math.max(0, Math.min(CUE_LIMITS.ticks, ticks));
  }

  say(str: number, ticks: number): number {
    const key = this.names.strings[str];
    const line = key === undefined ? undefined : this.doc.strings[key];
    if (!line) {
      this.note(`say: no string number ${str}`);
      return this.block(0);
    }
    const text = line.text.slice(0, CUE_LIMITS.textLength);
    // Left out, the length follows the text: a short pause, then about a tenth of a second for each character and a bit.
    const length = ticks > 0 ? this.cueTicks(ticks) : Math.min(CUE_LIMITS.ticks, 30 + Math.ceil(text.length * 0.7));
    const cue: Extract<Cue, { kind: 'say' }> = { kind: 'say', id: ++this.cueSeq, ticks: length, speaker: line.speaker.slice(0, CUE_LIMITS.speakerLength), text };
    if (this.cue(cue)) {
      const portrait = portraitOf(this.doc, line);
      this.remember({ id: cue.id, tick: this.sim.tick, kind: 'line', speaker: cue.speaker, text, ...(line.help && { help: line.help }), ...(portrait && { portrait }), ...(line.voice && { voice: line.voice.tag }) });
    }
    if (!this.skipping) this.lastSay = { cue, end: this.clock + length };
    return this.block(length);
  }

  /** The line that has had its whole length leaves the floor, and the next one waiting takes it. */
  private releaseComms(): void {
    const shown = this.commsShown;
    if (shown) {
      if (!shown.sent) {
        this.send(shown);
        return;
      }
      if (shown.end > this.clock) return;
      this.commsShown = undefined;
    }
    const next = this.commsPending.shift();
    if (next) this.present(next);
  }

  /** Gives the line the floor; it is sent now if the tick has a cue left, else on the next. */
  private present(line: CommsLine): void {
    const shown = { line, cue: line.cue, end: this.clock + line.cue.ticks, sent: false };
    this.commsShown = shown;
    if (this.cuesMade < CUE_LIMITS.perTick) this.send(shown);
  }

  private send(shown: NonNullable<MissionDirector['commsShown']>): void {
    this.cuesMade++;
    shown.cue = { ...shown.line.cue, id: ++this.cueSeq };
    shown.end = this.clock + shown.cue.ticks;
    shown.sent = true;
    this.cues.push(shown.cue);
    shown.entry = this.remember(this.entryOf(shown.cue));
    if (shown.line.wait) shown.line.wait.due = shown.end;
  }

  private entryOf(cue: CommsCue): CommsEntry {
    return { id: cue.id, tick: this.sim.tick, kind: 'line', speaker: cue.speaker, text: cue.text, ...(cue.help && { help: cue.help }), ...(cue.portrait && { portrait: cue.portrait }), ...(cue.voice && { voice: cue.voice }) };
  }

  /** A line that will not be spoken: it goes to the history only, and whoever waits for it carries on. */
  private silence(line: CommsLine): void {
    if (line.wait && line.wait.due > this.clock) line.wait.due = this.clock;
    const cue: CommsCue = { ...line.cue, id: ++this.cueSeq, ticks: 0, silent: true };
    this.remember({ ...this.entryOf(cue), cut: true });
    if (this.silentMade++ >= MISSION_LIMITS.silentPerStep) {
      if (this.silentMade === MISSION_LIMITS.silentPerStep + 1) this.note('comms: too many unspoken messages in one tick; the rest are not sent');
      return;
    }
    this.cues.push(cue);
  }

  private interrupt(run: number): void {
    if (this.interrupted.includes(run)) return;
    if (this.interrupted.length >= MISSION_LIMITS.interrupted) this.interrupted.shift();
    this.interrupted.push(run);
  }

  /** Every waiting BOTTOM line of a run other than `run` goes unspoken: the newest conversation is the one that is heard. */
  private silenceWaiting(run: number): void {
    const waiting = this.commsPending;
    for (let i = 0; i < waiting.length; i++) {
      const line = waiting[i];
      if (line.run === run || holdsFloor(line)) continue;
      waiting.splice(i--, 1);
      this.interrupt(line.run);
      this.silence(line);
    }
  }

  /** Puts a line in the queue at `at`. A full queue makes room for a CRITICAL line by giving up a BOTTOM one. False if it goes unspoken. */
  private queueLine(line: CommsLine, at: number): boolean {
    const waiting = this.commsPending;
    if (waiting.length >= CUE_LIMITS.commsQueue) {
      let drop = -1;
      if (holdsFloor(line)) for (let i = waiting.length - 1; i >= 0 && drop < 0; i--) if (!holdsFloor(waiting[i])) drop = i;
      this.note('comms: too many messages waiting; one was not spoken');
      if (drop < 0) {
        this.silence(line);
        return false;
      }
      this.silence(waiting.splice(drop, 1)[0]);
      if (drop < at) at--;
    }
    waiting.splice(at, 0, line);
    return true;
  }

  /**
   * Who talks when. A run's lines are one conversation and play in order. A line from another run cuts off a BOTTOM line, and the
   * rest of that conversation is not spoken; it waits for a CRITICAL or MODAL one, where only the newest BOTTOM conversation is kept.
   * False if the line will not be spoken.
   */
  private admit(line: CommsLine): boolean {
    if (!holdsFloor(line) && this.interrupted.includes(line.run)) {
      this.silence(line);
      return false;
    }
    const waiting = this.commsPending;
    // Nothing is ever left waiting with the floor empty (see `releaseComms` and `skipScene`).
    const shown = this.commsShown;
    if (!shown) {
      this.present(line);
      return true;
    }
    const floor = shown.line;
    if (floor.run === line.run) {
      // Straight after the rest of its conversation, but never ahead of a CRITICAL line that was waiting first.
      let at = 0;
      for (let i = 0; i < waiting.length; i++) if (waiting[i].run === line.run || holdsFloor(waiting[i])) at = i + 1;
      return this.queueLine(line, at);
    }
    if (holdsFloor(floor)) {
      this.silenceWaiting(line.run);
      return this.queueLine(line, waiting.length);
    }
    // Cut off what has the floor. Sent, it only has to be marked; not sent yet, it goes out unspoken.
    this.interrupt(floor.run);
    this.commsShown = undefined;
    if (!shown.sent) this.silence(floor);
    else {
      if (shown.entry) shown.entry.cut = true;
      if (floor.wait && floor.wait.due > this.clock) floor.wait.due = this.clock;
    }
    this.silenceWaiting(line.run);
    // A BOTTOM line plays at once; a CRITICAL one keeps its place behind any that were already waiting.
    if (!holdsFloor(line) || !waiting.length) {
      this.present(line);
      return true;
    }
    this.present(waiting.shift()!);
    return this.queueLine(line, waiting.length);
  }

  speaking(): number {
    const shown = this.commsShown;
    return (shown && (!shown.sent || shown.end > this.clock)) || this.commsPending.length ? 1 : 0;
  }

  comms(str: number, mode: number, ticks: number, wait: boolean): number {
    const key = this.names.strings[str];
    const line = key === undefined ? undefined : this.doc.strings[key];
    if (!line) {
      this.note(`comms: no string number ${str}`);
      return wait ? this.block(0) : 0;
    }
    if (!Number.isInteger(mode) || mode < 0 || mode >= COMMS_MODES.length) {
      this.note('comms: the mode is BOTTOM or MODAL or CRITICAL');
      return wait ? this.block(0) : 0;
    }
    return this.raiseComms(line, portraitOf(this.doc, line), COMMS_MODES[mode], ticks, wait, this.fs!.run);
  }

  /** A comms message for free text (the dev tool); the same cue a script's `comms` makes. */
  devComms(speaker: string, text: string, portrait: string | undefined, mode: number, ticks: number): number {
    if (!Number.isInteger(mode) || mode < 0 || mode >= COMMS_MODES.length) return 0;
    return this.raiseComms({ speaker, text }, portrait, COMMS_MODES[mode], ticks, false, --this.devRuns);
  }

  private raiseComms(from: LevelString, portrait: string | undefined, mode: (typeof COMMS_MODES)[number], ticks: number, wait: boolean, run: number): number {
    const text = from.text.slice(0, CUE_LIMITS.textLength);
    let length: number;
    if (ticks > 0) length = this.cueTicks(ticks);
    else if (from.voice) length = this.cueTicks(Math.ceil(from.voice.ms / 100) + 2 * VOICE_PAUSE_TICKS);
    else {
      // Left out, the length follows the text: a short pause, then about a tenth of a second a character and a bit, plus the waits.
      const { chars, waitMs } = briefingLength(text);
      length = Math.min(CUE_LIMITS.ticks, 30 + Math.ceil(chars * 0.7) + Math.ceil(waitMs / 100));
    }
    const cue: CommsCue = {
      kind: 'comms', id: 0, ticks: Math.max(CUE_LIMITS.commsMinTicks, length), mode, speaker: from.speaker.slice(0, CUE_LIMITS.speakerLength), text,
      ...(portrait && { portrait }), ...(from.voice && { voice: from.voice.tag }), ...(from.help && { help: from.help.slice(0, CUE_LIMITS.textLength) }),
    };
    this.note(`comms (${mode}): ${cue.speaker ? cue.speaker + ': ' : ''}${text}`);
    const line: CommsLine = { cue, run, wait: undefined };
    if (this.skipping) {
      this.silence(line);
      return wait ? this.block(0) : 0;
    }
    const spoken = this.admit(line);
    if (!wait) return spoken ? 1 : 0;
    this.block(spoken ? HOLD_UNTIL : 0);
    if (spoken) {
      line.wait = this.waits[this.waits.length - 1];
      if (this.commsShown?.line === line && this.commsShown.sent) line.wait.due = this.commsShown.end;
    }
    return 0;
  }

  camera(marker: number, zoom: number, ticks: number): number {
    const m = this.marker(marker);
    if (!this.scene || !m) {
      this.note(!this.scene ? 'camera: only inside a cutscene' : `camera: no marker number ${marker}`);
      return this.block(0);
    }
    const length = this.cueTicks(ticks);
    const cue: Extract<Cue, { kind: 'camera' }> = { kind: 'camera', id: ++this.cueSeq, ticks: length, x: m.x + 0.5, y: m.y + 0.5, zoom: zoom <= 0 ? 100 : Math.max(CUE_LIMITS.zoomMin, Math.min(CUE_LIMITS.zoomMax, zoom)) };
    this.cue(cue);
    this.lastCamera = cue;
    this.following = undefined;
    return this.block(length);
  }

  /** `follow(U_X, zoom, ticks)`: like `camera`, onto a unit; the camera then stays on it until the scene ends or the unit dies (which also ends the wait early). */
  follow(obj: number, zoom: number, ticks: number): number {
    const e = this.entityOf(obj);
    if (!this.scene || e < 0) {
      this.note(!this.scene ? 'follow: only inside a cutscene' : `follow: no live object number ${obj}`);
      return this.block(0);
    }
    if (this.skipping) return this.block(0);
    const length = this.cueTicks(ticks);
    const x = this.sim.pos.f.x[e] / TILE;
    const y = this.sim.pos.f.y[e] / TILE;
    const z = zoom <= 0 ? 100 : Math.max(CUE_LIMITS.zoomMin, Math.min(CUE_LIMITS.zoomMax, zoom));
    this.cue({ kind: 'follow', id: ++this.cueSeq, ticks: length, unit: e, x, y, zoom: z });
    this.lastCamera = { kind: 'follow', id: this.cueSeq, ticks: length, unit: e, x, y, zoom: z };
    this.block(length);
    this.following = { handle: this.sim.world.handle(e), x, y, zoom: z, wait: this.waits[this.waits.length - 1] };
    return 0;
  }

  /**
   * The dev tool: follows the finished unit nearest to a spot (tile coordinates, within 4 tiles), starting a running scene if none is on (end it with
   * the scene End control). Waits for nothing. Returns false when no unit is near.
   */
  /**
   * The dev tool for spawn groups: `spawn` makes four Scouts for a faction slot at a tile into the group, `order` sends the group
   * to attack-move to a tile, `hold` and `release` freeze and free it, `remove` takes it out. Returns how many units it reached.
   */
  devGroup(action: 'spawn' | 'order' | 'hold' | 'release' | 'remove', group: number, slot: number, tx: number, ty: number): number {
    switch (action) {
      case 'spawn': {
        const owner = this.ownerOf(slot);
        const list = this.liveGroup(group);
        if (owner < 0 || !list || !this.classFor(owner, SCOUT_CLASS.name)) return 0;
        const made = devSpawn(this.sim, owner, SCOUT_CLASS.name, tx, ty, Math.min(4, MISSION_LIMITS.groupSize - list.length));
        if (made) for (const e of made.entities) list.push(this.sim.world.handle(e));
        return made?.entities.length ?? 0;
      }
      case 'order': {
        const list = this.liveGroup(group);
        let ok = 0;
        if (list) for (const h of list) ok += this.orderEntity(this.sim.world.resolve(h), TaskType.Attack, { x: tx, y: ty });
        return ok;
      }
      case 'hold':
      case 'release':
        return this.holdGroup(group, action === 'hold' ? 1 : 0);
      default:
        return this.removeGroup(group);
    }
  }

  devFollow(tx: number, ty: number, zoom: number, ticks: number): boolean {
    const sim = this.sim;
    let best = -1;
    let bestD = 16;
    for (const e of sim.unit.dense) {
      if (sim.isSite(e)) continue;
      const dx = sim.pos.f.x[e] / TILE - tx;
      const dy = sim.pos.f.y[e] / TILE - ty;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    if (best < 0) return false;
    if (!this.scene) {
      this.scene = 'running';
      this.sceneOwner = -1;
      this.sceneStart = this.clock;
      this.skipping = false;
      this.sceneRevision++;
      this.note('a scene began (dev follow)');
    }
    const x = sim.pos.f.x[best] / TILE;
    const y = sim.pos.f.y[best] / TILE;
    const z = zoom <= 0 ? 100 : Math.max(CUE_LIMITS.zoomMin, Math.min(CUE_LIMITS.zoomMax, zoom));
    const length = this.cueTicks(ticks);
    this.cues.push({ kind: 'follow', id: ++this.cueSeq, ticks: length, unit: best, x, y, zoom: z });
    this.lastCamera = { kind: 'follow', id: this.cueSeq, ticks: length, unit: best, x, y, zoom: z };
    this.following = { handle: sim.world.handle(best), x, y, zoom: z, wait: undefined };
    return true;
  }

  /** While the camera follows a unit: keep its last position, and when it is gone cut to where it fell and end the wait of the trigger that asked. */
  private checkFollow(): void {
    const f = this.following;
    if (!f) return;
    const e = this.sim.world.resolve(f.handle);
    if (e >= 0) {
      f.x = this.sim.pos.f.x[e] / TILE;
      f.y = this.sim.pos.f.y[e] / TILE;
      if (this.lastCamera?.kind === 'follow') {
        this.lastCamera.x = f.x;
        this.lastCamera.y = f.y;
      }
      return;
    }
    this.following = undefined;
    this.note('follow: the unit is gone; the camera stays where it fell');
    const cue: Extract<Cue, { kind: 'camera' }> = { kind: 'camera', id: ++this.cueSeq, ticks: 0, x: f.x, y: f.y, zoom: f.zoom };
    this.cue(cue);
    this.lastCamera = cue;
    if (f.wait && f.wait.due > this.clock) f.wait.due = this.clock;
  }

  fade(to: number, ticks: number): number {
    if (!this.scene) {
      this.note('fade: only inside a cutscene');
      return this.block(0);
    }
    const length = this.cueTicks(ticks);
    this.cue({ kind: 'fade', id: ++this.cueSeq, ticks: length, to: to ? 1 : 0 });
    this.fadeBlack = to !== 0;
    return this.block(length);
  }

  hint(str: number, ticks: number): number {
    const key = this.names.strings[str];
    const line = key === undefined ? undefined : this.doc.strings[key];
    if (!line) {
      this.note(`hint: no string number ${str}`);
      return 0;
    }
    return this.showHint(line.text, ticks);
  }

  /** The hint banner for free text (the dev tool); the same cue a script's `hint` makes. */
  devHint(text: string, ticks: number): number {
    return this.showHint(text, ticks);
  }

  private showHint(raw: string, ticks: number): number {
    const text = raw.slice(0, CUE_LIMITS.textLength);
    this.note(`hint: ${text}`);
    const id = ++this.cueSeq;
    if (this.cue({ kind: 'hint', id, ticks: ticks > 0 ? this.cueTicks(ticks) : Math.min(CUE_LIMITS.ticks, 50 + Math.ceil(text.length * 0.7)), text })) {
      this.remember({ id, tick: this.sim.tick, kind: 'hint', speaker: '', text });
    }
    return 1;
  }

  /** A choice prompt for free text (the dev tool); the same cue a script's `ask` makes. */
  devAsk(prompt: string, options: readonly string[]): number {
    return this.raiseChoice(prompt, options.map((t) => t.slice(0, CUE_LIMITS.choiceLabelLength)));
  }

  choice(prompt: number, list: readonly number[]): number {
    const text = (n: number): string | undefined => {
      const key = this.names.strings[n];
      return key === undefined ? undefined : this.doc.strings[key]?.text;
    };
    const asked = text(prompt);
    const options: string[] = [];
    for (const n of list) {
      const t = text(n);
      if (t === undefined) {
        this.note(`choice: no string number ${n}`);
        return 0;
      }
      options.push(t.slice(0, CUE_LIMITS.choiceLabelLength));
    }
    if (asked === undefined) {
      this.note('choice: needs a prompt string and two to four option strings');
      return 0;
    }
    return this.raiseChoice(asked, options);
  }

  private raiseChoice(asked: string, options: string[]): number {
    if (options.length < 2 || options.length > CUE_LIMITS.choiceOptions) {
      this.note('choice: needs a prompt string and two to four option strings');
      return 0;
    }
    // A prompt is a question to the player: it is shown even while a scene is being skipped, but the cue cap still holds.
    if (this.cuesMade++ >= CUE_LIMITS.perTick) return 0;
    const cue: Extract<Cue, { kind: 'choice' }> = { kind: 'choice', id: ++this.cueSeq, ticks: 0, prompt: asked.slice(0, CUE_LIMITS.textLength), options };
    this.pendingChoice = cue;
    this.cues.push(cue);
    this.note(`choice: ${cue.prompt} (${options.join(' / ')})`);
    return 1;
  }

  // --- later world and unit calls ------------------------------------------------------------------

  /** Takes one of the step's heavy-call allowances; false (and one note a step) when they are used up. */
  private allowHeavy(name: string): boolean {
    if (this.heavy < MISSION_LIMITS.heavyPerStep) {
      this.heavy++;
      return true;
    }
    if (!this.heavyNoted) {
      this.heavyNoted = true;
      this.note(`${name}: too many heavy calls in one step (${MISSION_LIMITS.heavyPerStep}); the rest were skipped`);
    }
    return false;
  }

  /** The AI of a computer faction, made known by the server (a faction without one answers 0 to the `ai` calls). */
  registerAi(slot: number, ai: AiControl): void {
    this.ai.set(slot, ai);
  }

  drop(faction: number, marker: number): number {
    const owner = this.ownerOf(faction);
    const m = this.marker(marker);
    if (owner < 0 || !m || this.sim.drops.some((p) => p.owner === owner) || !this.allowHeavy('drop')) return 0;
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

  terrain(marker: number, radius: number, elevation: number): number {
    const m = this.marker(marker);
    if (!m || radius < 0 || elevation < -9 || elevation > 8 || !this.allowHeavy('terrain')) return 0;
    const cells = devPaintTerrain(this.sim, m.x, m.y, Math.min(MISSION_LIMITS.terrainRadius, radius), elevation);
    if (cells.length) this.terrainPatches.push(cells);
    return cells.length / 2;
  }

  private blastVisit(e: number): void {
    if (this.blastLen < this.blast.length && this.sim.unit.has(e) && !this.sim.isSite(e)) this.blast[this.blastLen++] = e;
  }

  explode(marker: number, radius: number, damage: number): number {
    const m = this.marker(marker);
    if (!m || radius < 1 || damage < 1 || !this.allowHeavy('explode')) return 0;
    const r = Math.min(MISSION_LIMITS.explodeRadius, radius);
    this.blastLen = 0;
    this.sim.spatial.forEachInRadius((m.x + 0.5) * TILE, (m.y + 0.5) * TILE, r * TILE, this.blastFn);
    const hp = Math.min(1000, damage);
    let n = 0;
    // Collected first: a death during the hits must not change what is being visited.
    for (let i = 0; i < this.blastLen; i++) {
      const e = this.blast[i];
      if (!this.sim.unit.has(e) || !this.sim.health.has(e)) continue;
      if (this.sim.immune[this.sim.unit.f.owner[e]] === 1) continue;
      this.sim.damage(e, hp, 0);
      n++;
    }
    return n;
  }

  startFires(marker: number, count: number): number {
    const m = this.marker(marker);
    if (!m || !this.allowHeavy('fire')) return 0;
    return devFire(this.sim, m.x, m.y, 'ground', Math.max(1, Math.min(MISSION_LIMITS.fires, count)));
  }

  stun(obj: number, ticks: number): number {
    const e = this.entityOf(obj);
    if (e < 0 || !this.sim.unit.has(e) || ticks < 1) return 0;
    this.sim.stun(e, Math.min(MISSION_LIMITS.stunTicks, ticks));
    return 1;
  }

  breakModule(obj: number, index: number): number {
    const e = this.entityOf(obj);
    if (e < 0 || !this.sim.unit.has(e) || this.sim.isSite(e)) return 0;
    const before = this.sim.modules.f.broken[e];
    this.sim.breakPart(e, index);
    return this.sim.modules.f.broken[e] !== before ? 1 : 0;
  }

  repair(obj: number): number {
    const e = this.entityOf(obj);
    if (e < 0 || !this.sim.unit.has(e) || this.sim.isSite(e)) return 0;
    this.sim.repairModules(e, Number.MAX_SAFE_INTEGER);
    if (this.sim.health.has(e)) {
      this.sim.health.f.hp[e] = this.sim.stats(e).hp;
      this.sim.health.markChanged(e);
    }
    return 1;
  }

  setModule(obj: number, index: number, on: number): number {
    const e = this.entityOf(obj);
    if (e < 0 || !this.sim.unit.has(e) || this.sim.isSite(e)) return 0;
    return this.sim.setModule(e, index, on !== 0, false) ? 1 : 0;
  }

  patrol(obj: number, a: number, b: number): number {
    const h = this.objectHandles[obj];
    if (h === undefined || h < 0) return 0;
    const i = this.patrols.findIndex((p) => p.handle === h);
    if (a < 0 && b < 0) {
      if (i < 0) return 0;
      this.patrols.splice(i, 1);
      return 1;
    }
    if (!this.marker(a) || !this.marker(b) || this.entityOf(obj) < 0) return 0;
    if (i >= 0) this.patrols.splice(i, 1);
    if (this.patrols.length >= MISSION_LIMITS.patrols) {
      this.note(`patrol: too many patrols (${MISSION_LIMITS.patrols})`);
      return 0;
    }
    this.patrols.push({ handle: h, a, b, toB: true });
    return 1;
  }

  /** Every `patrolInterval` ticks: each patrolling unit that has stopped is sent to its other end. A unit that is gone ends its patrol. */
  private stepPatrols(): void {
    const sim = this.sim;
    for (let i = this.patrols.length - 1; i >= 0; i--) {
      const p = this.patrols[i];
      const e = sim.world.resolve(p.handle);
      if (e < 0 || !sim.unit.has(e)) {
        this.patrols.splice(i, 1);
        continue;
      }
      if ((sim.tasks[e]?.count ?? 0) > 0) continue;
      const m = this.marker(p.toB ? p.b : p.a);
      if (!m) continue;
      try {
        if (sim.issueCommand(sim.unit.f.owner[e], e, TaskType.Attack, m.x, m.y, -1, false)) p.toB = !p.toB;
      } catch {
        // An order the unit cannot take (no motor): the patrol simply does nothing.
      }
    }
  }

  aiAttack(faction: number, marker: number): number {
    const ai = this.ai.get(faction);
    const m = this.marker(marker);
    if (!ai || !m) return 0;
    ai.attackAt(m.x, m.y);
    return 1;
  }

  /** The dev tool: the AI of a faction slot attacks a tile. */
  aiAttackAt(slot: number, x: number, y: number): boolean {
    const ai = this.ai.get(slot);
    if (!ai) return false;
    ai.attackAt(x, y);
    return true;
  }

  aiPace(faction: number, percent: number): number {
    const ai = this.ai.get(faction);
    if (!ai || percent < 25 || percent > 400) return 0;
    ai.setPace(percent / 100);
    return 1;
  }

  aiNoAttack(faction: number, ticks: number): number {
    const ai = this.ai.get(faction);
    if (!ai) return 0;
    ai.holdAttacks(this.sim.tick + Math.max(0, Math.min(MISSION_LIMITS.aiHold, ticks)));
    return 1;
  }

  aiOn(faction: number): number {
    const ai = this.ai.get(faction);
    if (!ai) return 0;
    ai.active = true;
    return 1;
  }

  aiOff(faction: number): number {
    const ai = this.ai.get(faction);
    if (!ai) return 0;
    ai.active = false;
    return 1;
  }

  // --- points of interest -------------------------------------------------------------------------

  private poiSeq = 0;

  /** A point of interest at a spot in tile coordinates (the dev tool). Returns its id, or 0 when full. */
  addPoiAt(x: number, y: number): number {
    return this.addPoi(x, y);
  }

  private addPoi(x: number, y: number): number {
    if (this.pois.length >= MISSION_LIMITS.pois) {
      this.note('poi: too many points of interest (16)');
      return 0;
    }
    const id = ++this.poiSeq;
    this.pois.push({ id, x, y });
    this.revision++;
    this.note(`point of interest ${id} shown`);
    return id;
  }

  poi(marker: number): number {
    const m = this.marker(marker);
    if (!m) {
      this.note(`poi: no marker number ${marker}`);
      return 0;
    }
    return this.addPoi(m.x + 0.5, m.y + 0.5);
  }

  poiRegion(region: number): number {
    const r = this.doc.regions[region];
    if (!r) {
      this.note(`poi: no region number ${region}`);
      return 0;
    }
    return this.addPoi(r.x + r.w / 2, r.y + r.h / 2);
  }

  movePoi(id: number, marker: number): number {
    const p = this.pois.find((q) => q.id === id);
    const m = this.marker(marker);
    if (!p || !m) return 0;
    p.x = m.x + 0.5;
    p.y = m.y + 0.5;
    this.revision++;
    return 1;
  }

  clearPoi(id: number): number {
    const before = this.pois.length;
    if (id === -1) this.pois.length = 0;
    else {
      const i = this.pois.findIndex((q) => q.id === id);
      if (i >= 0) this.pois.splice(i, 1);
    }
    const n = before - this.pois.length;
    if (n) {
      this.revision++;
      this.note(id === -1 ? `${n} point${n === 1 ? '' : 's'} of interest cleared` : `point of interest ${id} cleared`);
    }
    return n;
  }

  poiShown(id: number): number {
    return this.pois.some((q) => q.id === id) ? 1 : 0;
  }

  // --- overlays and effect cues ---------------------------------------------------------------------

  private overlaySeq = 0;

  private addOverlay(o: { kind: 'region' | 'arrow' | 'ui'; x: number; y: number; w: number; h: number; unit: number; handle: number; ui?: UiPart }): number {
    if (this.overlays.length >= MISSION_LIMITS.overlays) {
      this.note(`overlay: too many overlays (${MISSION_LIMITS.overlays})`);
      return 0;
    }
    const id = ++this.overlaySeq;
    this.overlays.push({ id, ...o });
    this.revision++;
    this.note(`overlay ${id} shown`);
    return id;
  }

  highlight(region: number): number {
    const r = this.doc.regions[region];
    if (!r) {
      this.note(`highlight: no region number ${region}`);
      return 0;
    }
    return this.addOverlay({ kind: 'region', x: r.x, y: r.y, w: r.w, h: r.h, unit: -1, handle: -1 });
  }

  arrow(obj: number): number {
    const e = this.entityOf(obj);
    if (e < 0) {
      this.note(`arrow: no live object number ${obj}`);
      return 0;
    }
    return this.addOverlay({ kind: 'arrow', x: 0, y: 0, w: 0, h: 0, unit: e, handle: this.sim.world.handle(e) });
  }

  point(part: number): number {
    const ui = UI_PARTS[part];
    if (ui === undefined) {
      this.note(`point: no screen part number ${part}`);
      return 0;
    }
    const had = this.overlays.find((o) => o.ui === ui);
    if (had) return had.id;
    return this.addOverlay({ kind: 'ui', x: 0, y: 0, w: 0, h: 0, unit: -1, handle: -1, ui });
  }

  /** A region highlight (dev tool) or fixed arrow at a spot, in tile coordinates. */
  addOverlayAt(kind: 'region' | 'arrow', x: number, y: number): number {
    return kind === 'region' ? this.addOverlay({ kind, x: Math.floor(x) - 3, y: Math.floor(y) - 3, w: 6, h: 6, unit: -1, handle: -1 }) : this.addOverlay({ kind, x, y, w: 0, h: 0, unit: -1, handle: -1 });
  }

  clearOverlay(id: number): number {
    const before = this.overlays.length;
    if (id === -1) this.overlays.length = 0;
    else {
      const i = this.overlays.findIndex((q) => q.id === id);
      if (i >= 0) this.overlays.splice(i, 1);
    }
    const n = before - this.overlays.length;
    if (n) {
      this.revision++;
      this.note(id === -1 ? `${n} overlay${n === 1 ? '' : 's'} cleared` : `overlay ${id} cleared`);
    }
    return n;
  }

  /** An arrow on a unit that is gone goes with it. */
  private checkOverlays(): void {
    let changed = false;
    for (let i = this.overlays.length - 1; i >= 0; i--) {
      const o = this.overlays[i];
      if (o.kind === 'arrow' && o.handle >= 0 && this.sim.world.resolve(o.handle) < 0) {
        this.overlays.splice(i, 1);
        changed = true;
      }
    }
    if (changed) this.revision++;
  }

  effect(kind: number, marker: number, size: number): number {
    const m = this.marker(marker);
    const effect = CUE_EFFECTS[kind];
    if (!m || !effect) {
      this.note(`effect: ${!effect ? `no effect number ${kind}` : `no marker number ${marker}`}`);
      return 0;
    }
    this.cue({ kind: 'effect', id: ++this.cueSeq, ticks: 0, effect, x: m.x + 0.5, y: m.y + 0.5, size: size > 0 ? Math.min(CUE_LIMITS.effectSizeMax, size) : 3 });
    return 1;
  }

  sound(which: number): number {
    const tag = CUE_SOUNDS[which];
    if (!tag) {
      this.note(`sound: no sound number ${which}`);
      return 0;
    }
    this.cue({ kind: 'sound', id: ++this.cueSeq, ticks: 0, tag });
    return 1;
  }

  /** `str` of -1 gives the usual music back. */
  music(str: number): number {
    const key = str < 0 ? '' : this.names.strings[str];
    const track = key === undefined ? undefined : str < 0 ? '' : (this.doc.strings[key]?.text ?? '').slice(0, CUE_LIMITS.trackLength);
    if (track === undefined) {
      this.note(`music: no string number ${str}`);
      return 0;
    }
    this.cue({ kind: 'music', id: ++this.cueSeq, ticks: 0, track });
    return 1;
  }

  /** A cue from the dev tools (not counted against the script's per-tick cap); its id is replaced. */
  devCue(c: Cue): void {
    this.cues.push({ ...c, id: ++this.cueSeq });
  }

  /** The tile of every point of interest in view of the player's side (its team too) now? Those are removed for good. */
  private checkPois(): void {
    if (!this.fog) return;
    const sim = this.sim;
    const mine = new Set<number>();
    for (const f of this.doc.factions) {
      if (f.kind !== 'player') continue;
      const owner = this.owners.get(f.slot);
      if (owner === undefined) continue;
      mine.add(owner);
      const team = sim.teams.get(owner);
      if (team !== undefined) for (const [o, t] of sim.teams) if (t === team) mine.add(o);
    }
    if (!mine.size) return;
    const viewers = viewersOf(sim.world, mine, (e) => sim.stats(e), undefined, sim.sunNow(), sim.hazeNow());
    if (!viewers.length) return;
    let changed = false;
    for (let i = this.pois.length - 1; i >= 0; i--) {
      const p = this.pois[i];
      if (sim.canSee(mine.values().next().value!, viewers, p.x * TILE, p.y * TILE)) {
        this.note(`point of interest ${p.id} seen`);
        this.pois.splice(i, 1);
        changed = true;
        this.f0 = p.id;
        this.raiseEvent(MissionEvent.Seen, p.id, 0, 0, 0);
      }
    }
    if (changed) this.revision++;
  }

  /** What a client joining mid-scene needs to see what a client that watched from the start sees now (the line on show with its remaining ticks, the camera as already moved, the black screen). */
  activeCues(): Cue[] {
    const out: Cue[] = [];
    if (this.pendingChoice) out.push(this.pendingChoice);
    const shown = this.commsShown;
    if (shown?.sent && shown.end > this.clock) out.push({ ...shown.cue, ticks: shown.end - this.clock });
    if (!this.scene || this.skipping) return out;
    if (this.lastCamera) out.push({ ...this.lastCamera, ticks: 0 });
    if (this.fadeBlack) out.push({ kind: 'fade', id: this.cueSeq, ticks: 0, to: 1 });
    if (this.lastSay && this.lastSay.end > this.clock) out.push({ ...this.lastSay.cue, ticks: this.lastSay.end - this.clock });
    return out;
  }
}
