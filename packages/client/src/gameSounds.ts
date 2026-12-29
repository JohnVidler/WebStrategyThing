import { Cargo, Charge, CHARGE_RANGE, Construction, CpuState, CpuStatus, EnergyView, Health, Position, Shell, SimEvent, strikeIsAimed, TILE, Unit, type NetworkInfo, type ScoreEntry, type ServerMessage, type TickInfo } from '@wst/engine';
import { playSound, sound } from './sound';
import type { ClientState } from './state';

/** Credits below this raise `alert.low_credits`. */
const LOW_CREDITS = 50;
/** A silo this full counts as filling up (`building.silo_fill`). */
const SILO_FILLING = 0.75;
/** The share of its storage a starving grid must be down to before "power low" sounds, and the share it must recover to before it can sound again. */
const POWER_LOW = 0.1;
const POWER_RECOVERED = 0.25;
/** Own things below this share of their health sound `combat.damage_critical`. */
const CRITICAL_HP = 0.25;
/** Footprint (tiles per side) from which a building's death sounds large. */
const LARGE_BUILDING = 3;
/** Hit points from which a unit's death sounds large. */
const LARGE_UNIT_HP = 150;

/** A unit that moved for this many ticks and then sat still for `STILL_TICKS` has come to rest (`unit.stop`). */
const ROLLED_TICKS = 5;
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
  [SimEvent.Build]: 'building.construction_loop',
  [SimEvent.Charge]: 'building.charge_pad',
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
  private readonly cargo = new Map<number, number>();
  private readonly energy = new Map<number, number>();
  private readonly cpu = new Map<number, number>();
  private readonly critical = new Set<number>();
  /** Railguns seen charging, units drawing from a pad, and own charging pads. */
  private readonly railCharging = new Set<number>();
  private readonly drawing = new Set<number>();
  private readonly pads = new Set<number>();
  /** Units on the move: the tick each set off, and the last tick it moved. */
  private readonly setOff = new Map<number, number>();
  private readonly lastMoved = new Map<number, number>();
  private readonly engines = { ground: 0, air: 0, heavy: 0 };
  private rank = 0;

  private lobbyPlayers = new Set<number>();
  private lobbyHost = -1;
  private lobbyReady = false;
  private paused = false;
  private away = new Set<string>();
  private credits = 0;
  private lowPower = false;
  private powerOut = false;
  private networkCount = 0;
  private networkMembers = 0;
  /** The opening drop's timeline while it is still running; `tick` is the last tick already sounded. */
  private dropAt: { land: number; deploy: number; unlock: number; tick: number } | null = null;

  constructor(private readonly state: ClientState) {}

  // --- server messages -------------------------------------------------------------------

  onMessage(msg: ServerMessage): void {
    switch (msg.t) {
      case 'welcome':
        this.reset();
        sound.setAmbient('bed', 'ambient.battlefield');
        if (msg.lobby) playSound('lobby.join');
        break;
      case 'lobby': {
        const ids = new Set(msg.players.map((p) => p.id));
        if (this.lobbyPlayers.size) {
          for (const id of ids) if (!this.lobbyPlayers.has(id) && id !== this.state.myId) playSound('lobby.player_joined');
          for (const id of this.lobbyPlayers) if (!ids.has(id)) playSound('lobby.player_left');
          if (msg.hostId !== this.lobbyHost) playSound('lobby.host_changed');
        }
        const ready = msg.players.length >= msg.minPlayers;
        if (ready && !this.lobbyReady) playSound('lobby.ready');
        this.lobbyPlayers = ids;
        this.lobbyHost = msg.hostId;
        this.lobbyReady = ready;
        break;
      }
      case 'started':
        playSound('match.start');
        break;
      case 'drop':
        // Joining mid-fall (or after) hears only what is still to come.
        this.dropAt = { land: msg.land, deploy: msg.deploy, unlock: msg.unlock, tick: msg.tick };
        if (msg.tick < msg.land) playSound('match.drop_fall');
        break;
      case 'scoreboard':
        this.onScores(msg.players);
        break;
      case 'pause': {
        const paused = msg.reasons.length > 0;
        if (paused) this.stopEngines();
        if (paused && !this.paused) playSound('match.pause');
        else if (!paused && this.paused) playSound('match.resume');
        this.paused = paused;
        const away = new Set(msg.away.map((a) => a.name));
        for (const name of away) if (!this.away.has(name)) playSound('match.player_away');
        for (const name of this.away) if (!away.has(name)) playSound('match.player_back');
        this.away = away;
        break;
      }
      case 'defeated':
        playSound('match.defeat');
        playSound('sting.defeat');
        break;
      case 'matchOver': {
        this.stopEngines();
        const winners = msg.winners ?? [msg.winner];
        if (this.state.spectating) playSound('match.draw_or_over');
        else if (winners.includes(this.state.myId)) {
          playSound('match.victory');
          playSound('sting.victory');
        } else if (!this.state.defeated) {
          // A defeated player has already had theirs.
          playSound('match.defeat');
          playSound('sting.defeat');
        }
        playSound('match.standings');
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

  /** `alert.score_change` when your place in the standings changes. */
  private onScores(players: readonly ScoreEntry[]): void {
    const mine = players.find((p) => p.id === this.state.myId);
    if (!mine || this.state.spectating) return;
    let rank = 1;
    for (const p of players) if (p.score > mine.score) rank++;
    if (this.rank && rank !== this.rank) playSound('alert.score_change');
    this.rank = rank;
  }

  private onCredits(amount: number, capacity: number): void {
    const before = this.credits;
    this.credits = amount;
    if (this.state.inLobby) return;
    if (amount > before) {
      playSound('alert.credits_gained');
      if (capacity > 0) {
        if (amount >= capacity && before < capacity) playSound('building.silo_full');
        else if (amount >= capacity * SILO_FILLING && before < capacity * SILO_FILLING) playSound('building.silo_fill');
      }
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
    // Links: separate grids joining up, or one falling apart while its buildings are still there.
    if (this.networkCount && !this.state.inLobby) {
      if (list.length < this.networkCount && members >= this.networkMembers) playSound('building.link_connected');
      else if (list.length > this.networkCount && members <= this.networkMembers) playSound('building.link_broken');
    }
    this.networkCount = list.length;
    this.networkMembers = members;
  }

  // --- the world, once per tick -----------------------------------------------------------

  /** Call after applying a tick and before world.flush(), with the view centre for positional sounds. */
  onTick(info: TickInfo): void {
    const state = this.state;
    const drop = this.dropAt;
    if (drop) {
      if (drop.tick < drop.land && state.tick >= drop.land) playSound('match.drop_impact');
      if (drop.tick < drop.deploy && state.tick >= drop.deploy) playSound('match.drop_deploy');
      if (state.tick >= drop.unlock) {
        if (drop.tick < drop.unlock) playSound('match.drop_ready');
        this.dropAt = null;
      } else drop.tick = state.tick;
    }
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
        if (owner === me && stats?.structure && stats.chargeRate > 0) this.pads.add(e);
        if (!quiet && !state.inLobby) {
          if (sites.has(e) && owner === me) playSound('building.construction_start', p);
          else if (!stats?.structure && owner === me) playSound('unit.spawn', p);
          else if (!stats?.structure && owner !== me && !state.spectating) playSound('alert.enemy_spotted');
        }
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
        if (!quiet && !s.structure && (x !== s.x || y !== s.y)) {
          const last = this.lastMoved.get(e);
          if (last === undefined || state.tick - last >= STILL_TICKS) this.setOff.set(e, state.tick);
          this.lastMoved.set(e, state.tick);
        }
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
    const died = new Set<number>();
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
        died.add(a);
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

    // Own units' cargo, energy and processor state.
    if (!quiet) {
      const cargo = world.store(Cargo);
      for (const e of cargo.changed) {
        if (!cargo.has(e)) continue;
        const s = this.seen.get(e);
        const now = cargo.f.amount[e];
        const before = this.cargo.get(e) ?? now;
        this.cargo.set(e, now);
        if (!s || s.owner !== me) continue;
        if (now > before) playSound('unit.harvest', { x: s.x, y: s.y });
        else if (now < before && now === 0) playSound('unit.deposit', { x: s.x, y: s.y });
      }
      const energy = world.store(EnergyView);
      for (const e of energy.changed) {
        if (!energy.has(e)) continue;
        const s = this.seen.get(e);
        const now = energy.f.pct[e];
        const before = this.energy.get(e) ?? now;
        this.energy.set(e, now);
        if (s && s.owner === me && !s.structure && now >= 100 && before < 100) playSound('unit.charged', { x: s.x, y: s.y });
        if (now < before || now >= 100) this.drawing.delete(e);
        else if (now > before && s && s.owner === me && !s.structure && !this.drawing.has(e) && this.atPad(s)) {
          this.drawing.add(e);
          playSound('unit.charge', { x: s.x, y: s.y });
        }
      }
      const cpu = world.store(CpuStatus);
      for (const e of cpu.changed) {
        if (!cpu.has(e)) continue;
        const s = this.seen.get(e);
        const now = cpu.f.fault[e] ? -1 : cpu.f.state[e];
        const before = this.cpu.get(e) ?? now;
        this.cpu.set(e, now);
        if (!s || s.owner !== me || s.structure || now === before) continue;
        if (now === CpuState.NoPower) playSound('unit.flat', { x: s.x, y: s.y });
        else if (before === CpuState.NoPower && now !== CpuState.Offline) playSound('unit.revived', { x: s.x, y: s.y });
        else if (now === -1 || now === CpuState.Offline) playSound('unit.cpu_offline', { x: s.x, y: s.y });
      }
    }

    // Things that left: own buildings that vanish without dying were demolished (or their site cancelled).
    for (const e of world.despawned) {
      const s = this.seen.get(e);
      if (s && !died.has(e) && !quiet && s.structure && s.owner === me && !state.spectating) playSound('building.demolished', { x: s.x, y: s.y });
      this.seen.delete(e);
      this.cargo.delete(e);
      this.energy.delete(e);
      this.cpu.delete(e);
      this.critical.delete(e);
      this.railCharging.delete(e);
      this.drawing.delete(e);
      this.pads.delete(e);
      this.setOff.delete(e);
      this.lastMoved.delete(e);
    }
  }

  /** Whether a unit is within reach of one of your charging pads. */
  private atPad(unit: Seen): boolean {
    const sites = this.state.world.store(Construction);
    for (const e of this.pads) {
      const pad = this.seen.get(e);
      if (pad && !sites.has(e) && Math.hypot(pad.x - unit.x, pad.y - unit.y) <= pad.footprint / 2 + CHARGE_RANGE / TILE + 1) return true;
    }
    return false;
  }

  /** Units coming to rest (your own), and the engine loops of whatever is on the move near the view. */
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
      if (s && s.owner === this.state.myId && last - (this.setOff.get(e) ?? last) >= ROLLED_TICKS) playSound('unit.stop', { x: s.x, y: s.y });
      this.lastMoved.delete(e);
      this.setOff.delete(e);
    }
    for (const kind of ENGINES) {
      const n = engines[kind];
      sound.setAmbient(`engines.${kind}`, n ? `unit.move_loop.${kind}` : undefined);
      if (n) sound.setAmbientLevel(`engines.${kind}`, Math.min(1, n / ENGINES_FULL));
    }
  }

  private stopEngines(): void {
    this.setOff.clear();
    this.lastMoved.clear();
    for (const kind of ENGINES) sound.setAmbient(`engines.${kind}`, undefined);
  }

  /** Rain for as long as it is wet, as loud as the rain and storm in the air; thunder for strikes on open ground (strikes on units arrive as events). */
  private onWeather(tick: number, quiet: boolean): void {
    const state = this.state;
    const weather = state.weather;
    const wet = weather.wetness;
    sound.setAmbient('weather', wet > 0 ? 'ambient.rain' : undefined);
    if (wet > 0) sound.setAmbientLevel('weather', wet / 100);
    // In steps, so the level is not re-eased every tick.
    const wind = Math.round(state.wind / 5) / 20;
    sound.setAmbient('wind', wind > 0 ? 'ambient.wind' : undefined);
    if (wind > 0) sound.setAmbientLevel('wind', wind);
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
    this.cargo.clear();
    this.energy.clear();
    this.cpu.clear();
    this.critical.clear();
    this.railCharging.clear();
    this.drawing.clear();
    this.pads.clear();
    this.setOff.clear();
    this.lastMoved.clear();
  }

  private reset(): void {
    this.clearWorld();
    this.stopEngines();
    this.rank = 0;
    sound.setAmbient('weather', undefined);
    sound.setAmbient('wind', undefined);
    this.lobbyPlayers = new Set();
    this.lobbyHost = -1;
    this.lobbyReady = false;
    this.paused = false;
    this.away = new Set();
    this.credits = 0;
    this.dropAt = null;
    this.lowPower = false;
    this.powerOut = false;
    this.networkCount = 0;
    this.networkMembers = 0;
  }
}
