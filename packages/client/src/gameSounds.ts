import { Charge, Construction, CpuState, CpuStatus, Health, Position, Shell, SimEvent, strikeIsAimed, TILE, Unit, type NetworkInfo, type ServerMessage, type TickInfo } from '@wst/engine';
import { playSound, sound } from './sound';
import type { ClientState } from './state';

/** Credits below this raise `alert.low_credits`. */
const LOW_CREDITS = 50;
/** The share of its storage a starving grid must be down to before "power low" sounds, and the share it must recover to before it can sound again. */
const POWER_LOW = 0.1;
const POWER_RECOVERED = 0.25;
/** Own things below this share of their health sound `combat.damage_critical`. */
const CRITICAL_HP = 0.25;
/** Footprint (tiles per side) from which a building's death sounds large. */
const LARGE_BUILDING = 3;
/** Hit points from which a unit's death sounds large. */
const LARGE_UNIT_HP = 150;

/** A unit counts as still moving (for the engine loops) until it has sat still for this many ticks. */
const STILL_TICKS = 3;
/** Moving units of one kind near the view at which their engine loop is at full level. */
const ENGINES_FULL = 6;
const ENGINES = ['ground', 'air', 'heavy'] as const;

/** Events that are one sound at whoever the first payload names. */
const EVENT_TAGS: Partial<Record<number, string>> = {
  [SimEvent.Repair]: 'combat.repair',
  [SimEvent.RailShot]: 'combat.shot.rail',
  [SimEvent.RailSpoil]: 'combat.rail_spoil',
  [SimEvent.ShieldHit]: 'combat.shield_hit',
  [SimEvent.ShieldBurst]: 'combat.shield_burst',
  [SimEvent.FlameLand]: 'combat.flame_land',
  [SimEvent.Smoke]: 'combat.smoke',
  [SimEvent.Intercept]: 'combat.intercept',
  [SimEvent.Break]: 'combat.module_break',
  [SimEvent.DroneLaunch]: 'unit.drone_launch',
  [SimEvent.DroneDock]: 'unit.drone_dock',
};

/** What is remembered of an entity so its end can be told apart after it is gone. */
interface Seen {
  owner: number;
  structure: boolean;
  footprint: number;
  hp: number;
  flying: boolean;
  x: number;
  y: number;
}

/**
 * Turns what the server tells the client into sound tags (see SOUND_EVENTS.md): lobby and match
 * messages, plus the things that happen in the world each tick, worked out from the component
 * changes and replicated events. Does nothing while a tag has no sounds, so the cost is the
 * bookkeeping here and a map lookup per sound.
 */
export class GameSounds {
  private readonly seen = new Map<number, Seen>();
  private readonly cpu = new Map<number, number>();
  private readonly critical = new Set<number>();
  /** Railguns seen charging. */
  private readonly railCharging = new Set<number>();
  /** Units on the move: the last tick each one moved. */
  private readonly lastMoved = new Map<number, number>();
  private readonly engines = { ground: 0, air: 0, heavy: 0 };
  private credits = 0;
  private lowPower = false;
  private powerOut = false;
  constructor(private readonly state: ClientState) {}

  // --- server messages -------------------------------------------------------------------

  onMessage(msg: ServerMessage): void {
    switch (msg.t) {
      case 'welcome':
        this.reset();
        break;
      case 'pause': {
        if (msg.reasons.length > 0) this.stopEngines();
        break;
      }
      // The operator's recorded lines. No music sting or effect goes with them.
      case 'defeated':
        playSound('match.defeat');
        break;
      case 'matchOver': {
        this.stopEngines();
        if (this.state.spectating) break;
        const winners = msg.winners ?? [msg.winner];
        // A defeated player has already had theirs.
        if (winners.includes(this.state.myId)) playSound('match.victory');
        else if (!this.state.defeated) playSound('match.defeat');
        break;
      }
      case 'programResult':
        playSound(msg.ok ? 'ui.designer_save' : 'ui.designer_error');
        break;
      case 'designsLoaded':
        if (msg.errors.length) playSound('ui.error');
        else if (msg.reason === 'upload') playSound('ui.design_upload');
        else if (msg.reason === 'reset') playSound('ui.design_reset');
        break;
      case 'error':
        playSound('ui.error');
        break;
      case 'credits':
        this.onCredits(msg.amount, msg.capacity);
        break;
      case 'networks':
        this.onNetworks(msg.list);
        break;
      case 'radar':
        playSound('building.radar_ping', { x: msg.x / TILE, y: msg.y / TILE });
        if (msg.contacts.length) playSound('building.radar_contact', { x: msg.x / TILE, y: msg.y / TILE });
        break;
    }
  }

  private onCredits(amount: number, capacity: number): void {
    const before = this.credits;
    this.credits = amount;
    if (this.state.inLobby) return;
    if (amount > before) {
      if (capacity > 0 && amount >= capacity && before < capacity) playSound('building.silo_full');
    } else if (amount < LOW_CREDITS && before >= LOW_CREDITS) {
      playSound('alert.low_credits');
    }
  }

  private onNetworks(list: readonly NetworkInfo[]): void {
    let supply = 0;
    let demand = 0;
    let delivered = 0;
    let stored = 0;
    let capacity = 0;
    let members = 0;
    for (const n of list) {
      supply += n.supply;
      demand += n.demand;
      delivered += n.delivered;
      stored += n.stored;
      capacity += n.capacity;
      members += n.members.length;
    }
    // Starving: consumers wanted more than they got. Only worth an alert once the batteries are nearly flat (a grid
    // that is charging and discharging its storage dips in and out of starving all the time), and it stays low until
    // they have recovered a good way, so the alert cannot flutter.
    const starving = demand > 0 && delivered < demand;
    const reserve = capacity > 0 ? stored / capacity : 0;
    const low = starving && reserve < (this.lowPower ? POWER_RECOVERED : POWER_LOW);
    const out = members > 0 && supply === 0 && stored === 0;
    if (out && !this.powerOut) playSound('alert.power_out');
    else if (low && !this.lowPower && !out) playSound('alert.low_power');
    else if (!low && !out && (this.lowPower || this.powerOut)) playSound('alert.power_restored');
    this.lowPower = low;
    this.powerOut = out;
  }

  // --- the world, once per tick -----------------------------------------------------------

  /** Call after applying a tick and before world.flush(), with the view centre for positional sounds. */
  onTick(info: TickInfo): void {
    const state = this.state;
    const world = state.world;
    const unit = world.store(Unit);
    const pos = world.store(Position);
    const health = world.store(Health);
    const sites = world.store(Construction);
    const me = state.myId;
    const quiet = info.full; // the first view of the world is not a series of events

    if (info.full) this.clearWorld();

    const at = (e: number) => ({ x: pos.f.x[e] / TILE, y: pos.f.y[e] / TILE });

    // New things: spawns, construction sites, enemies coming into view.
    for (const e of unit.changed) {
      if (!unit.has(e)) continue;
      const stats = state.stats(e);
      const owner = unit.f.owner[e];
      if (!this.seen.has(e)) {
        const p = pos.has(e) ? at(e) : { x: 0, y: 0 };
        this.seen.set(e, {
          owner,
          structure: stats?.structure ?? false,
          footprint: stats?.footprint ?? 0,
          // Its hit points as they are now, not its maximum: a construction site starts partly built, and measuring it
          // against the maximum made its first update look like damage ("base under attack" for every new building).
          hp: health.has(e) ? health.f.hp[e] : (stats?.hp ?? 0),
          flying: stats?.flying ?? false,
          x: p.x,
          y: p.y,
        });
        if (!quiet && !state.inLobby && !stats?.structure && owner === me) playSound('unit.spawn', p);
      }
    }

    // Completed buildings: the construction marker goes away but the building stays.
    if (!quiet) {
      for (const e of sites.removed) {
        if (unit.has(e) && world.isAlive(e) && pos.has(e) && unit.f.owner[e] === me) playSound('building.complete', at(e));
      }
    }

    // Keep the last known position of everything that moves, for events that arrive as it vanishes.
    for (const e of pos.changed) {
      const s = this.seen.get(e);
      if (s && pos.has(e)) {
        const x = pos.f.x[e] / TILE;
        const y = pos.f.y[e] / TILE;
        if (!quiet && !s.structure && (x !== s.x || y !== s.y)) this.lastMoved.set(e, state.tick);
        s.x = x;
        s.y = y;
      }
    }
    this.onMovement();

    // A railgun beginning to charge (the shot and a spoiled charge are events).
    const charge = world.store(Charge);
    for (const e of charge.changed) {
      if (!charge.has(e) || charge.f.state[e] !== 0) this.railCharging.delete(e);
      else if (!this.railCharging.has(e)) {
        this.railCharging.add(e);
        if (!quiet && pos.has(e)) playSound('combat.rail_charge', at(e));
      }
    }
    for (const e of charge.removed) this.railCharging.delete(e);

    this.onWeather(info.tick, quiet);

    // Replicated events.
    for (let i = 0; i < info.events.length; i += 3) {
      const type = info.events[i];
      const a = info.events[i + 1];
      if (type === SimEvent.Shot) {
        const kind = state.stats(a)?.weapon?.kind;
        if (kind && kind !== 'tesla' && pos.has(a)) playSound(`combat.shot.${kind}`, at(a));
      } else if (type === SimEvent.Pulse || type === SimEvent.Lightning) {
        if (type === SimEvent.Lightning && !quiet) playSound('ambient.thunder');
        if (pos.has(a)) playSound('combat.tesla', at(a));
      } else if (type === SimEvent.Death) {
        this.onDeath(a);
      } else if (type === SimEvent.ShellHit || type === SimEvent.ShellBounce || type === SimEvent.ShellLand) {
        const shells = world.store(Shell);
        if (!pos.has(a) || !shells.has(a)) continue;
        const lobbed = shells.f.arc[a] > 0 && type !== SimEvent.ShellBounce;
        playSound(lobbed ? 'combat.shell_burst' : type === SimEvent.ShellHit ? 'combat.shell_hit' : type === SimEvent.ShellBounce ? 'combat.ricochet' : 'combat.miss', at(a));
      } else if (type === SimEvent.IonHit) {
        const b = info.events[i + 2];
        if (pos.has(b)) playSound('combat.ion_hit', at(b));
      } else if (type === SimEvent.Supply) {
        if (this.seen.get(a)?.owner === me && pos.has(a)) playSound('unit.supply', at(a));
      } else {
        const tag = EVENT_TAGS[type];
        if (tag && pos.has(a)) playSound(tag, at(a));
      }
    }

    // Damage: hit points that went down on something in view.
    for (const e of health.changed) {
      const s = this.seen.get(e);
      if (!health.has(e) || !s || quiet) {
        if (s && health.has(e)) s.hp = health.f.hp[e];
        continue;
      }
      const hp = health.f.hp[e];
      const before = s.hp;
      s.hp = hp;
      if (hp >= before) continue;
      const mine = s.owner === me;
      const max = state.stats(e)?.hp ?? 0;
      if (hp > 0) playSound(s.structure ? 'combat.hit_building' : 'combat.hit', { x: s.x, y: s.y });
      if (mine && hp > 0) {
        playSound(s.structure ? 'alert.base_under_attack' : 'alert.under_attack');
        if (max > 0 && hp / max < CRITICAL_HP && !this.critical.has(e)) {
          this.critical.add(e);
          playSound('combat.damage_critical', { x: s.x, y: s.y });
        }
      }
      if (max > 0 && hp / max >= CRITICAL_HP) this.critical.delete(e);
    }

    // Own units' processor state.
    if (!quiet) {
      const cpu = world.store(CpuStatus);
      for (const e of cpu.changed) {
        if (!cpu.has(e)) continue;
        const s = this.seen.get(e);
        const now = cpu.f.fault[e] ? -1 : cpu.f.state[e];
        const before = this.cpu.get(e) ?? now;
        this.cpu.set(e, now);
        if (!s || s.owner !== me || s.structure || now === before) continue;
        if (now === CpuState.NoPower) playSound('unit.flat', { x: s.x, y: s.y });
        else if (now === -1 || now === CpuState.Offline) playSound('unit.cpu_offline', { x: s.x, y: s.y });
      }
    }

    // Things that left.
    for (const e of world.despawned) {
      this.seen.delete(e);
      this.cpu.delete(e);
      this.critical.delete(e);
      this.railCharging.delete(e);
      this.lastMoved.delete(e);
    }
  }

  /** The engine loops of whatever is on the move near the view. */
  private onMovement(): void {
    const tick = this.state.tick;
    const engines = this.engines;
    engines.ground = engines.air = engines.heavy = 0;
    for (const [e, last] of this.lastMoved) {
      const s = this.seen.get(e);
      if (s && tick - last < STILL_TICKS) {
        if (sound.near(s.x, s.y)) engines[s.flying ? 'air' : s.hp >= LARGE_UNIT_HP ? 'heavy' : 'ground']++;
        continue;
      }
      this.lastMoved.delete(e);
    }
    for (const kind of ENGINES) {
      const n = engines[kind];
      sound.setAmbient(`engines.${kind}`, n ? `unit.move_loop.${kind}` : undefined);
      if (n) sound.setAmbientLevel(`engines.${kind}`, Math.min(1, n / ENGINES_FULL));
    }
  }

  private stopEngines(): void {
    this.lastMoved.clear();
    for (const kind of ENGINES) sound.setAmbient(`engines.${kind}`, undefined);
  }

  /** Thunder for strikes on open ground (strikes on units arrive as events). */
  private onWeather(tick: number, quiet: boolean): void {
    const state = this.state;
    const weather = state.weather;
    if (quiet) return;
    const strike = weather.lightning(state.seed, tick);
    if (strike !== 0 && !strikeIsAimed(strike)) playSound('ambient.thunder');
  }

  private onDeath(e: number): void {
    const s = this.seen.get(e);
    if (!s) return;
    const where = { x: s.x, y: s.y };
    const mine = s.owner === this.state.myId;
    const size = s.structure
      ? s.footprint >= LARGE_BUILDING ? 'death.building_large' : 'death.building'
      : s.flying ? 'death.unit_air' : s.hp >= LARGE_UNIT_HP ? 'death.unit_large' : 'death.unit_small';
    // One sound per death: whose it was is only the sound when its size has none.
    playSound(sound.has(size) ? size : mine ? 'death.own' : 'death.enemy', where);
    if (mine) playSound(s.structure ? 'alert.building_lost' : 'alert.unit_lost');
  }

  private clearWorld(): void {
    this.seen.clear();
    this.cpu.clear();
    this.critical.clear();
    this.railCharging.clear();
    this.lastMoved.clear();
  }

  private reset(): void {
    this.clearWorld();
    this.stopEngines();
    this.credits = 0;
    this.lowPower = false;
    this.powerOut = false;
  }
}
