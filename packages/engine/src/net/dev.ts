/*
 * Developer commands: the Dev Options menu of a development build (see client/src/devTools.ts) sends these
 * to a server started with WST_DEV_TOOLS=1. A production server refuses them all, and the client menu is
 * not compiled into a production build.
 */

import { UI_PARTS, type UiPart } from '../mission/cues';
import { cleanPortrait } from '../game/campaignMedia';
import { VOICE_SPEAKER_NAMES } from '../game/voice';

/** How a dev "end the match" button ends it. */
export type DevOutcome = 'win' | 'win-last-player' | 'win-no-power' | 'loss' | 'loss-no-power' | 'draw';

export const DEV_OUTCOMES: readonly DevOutcome[] = ['win', 'win-last-player', 'win-no-power', 'loss', 'loss-no-power', 'draw'];

/** What to remove near a point: any mix of units, buildings and resource fields. */
export interface DevRemoveScope {
  readonly units: boolean;
  readonly buildings: boolean;
  readonly resources: boolean;
}

export type DevCommand =
  /** Fog of war on or off for everyone in the room. */
  | { kind: 'fog'; on: boolean }
  /** Spawn `count` of the starter class `template` for `owner` (0 = neutral) around tile (x, y), fully built and charged. */
  | { kind: 'spawn'; owner: number; template: string; x: number; y: number; count: number }
  /** A matter field (neutral) at tile (x, y). */
  | { kind: 'field'; x: number; y: number; amount: number }
  /** Matter into the owner's silos (as far as they have room). */
  | { kind: 'give'; owner: number; amount: number }
  /** Remove things within `r` tiles of (x, y); `owner` -1 means anyone's. */
  | { kind: 'remove'; x: number; y: number; r: number; owner: number; scope: DevRemoveScope }
  /** Destroy everything an owner has (0 = neutral units and buildings). */
  | { kind: 'clear'; owner: number }
  /** Full health, repaired modules and full energy for an owner's forces (-1 = everyone's). */
  | { kind: 'heal'; owner: number }
  /** Hurt the listed units or buildings (entity ids, as selected on the map) by `amount` hit points each; enough kills them. */
  | { kind: 'damage'; ids: number[]; amount: number }
  /** Make the first of the listed units say voice line `line` (a `VoiceLine` number) now, whatever its chance and cooldowns: only its owner hears it. `speaker` (a `VoiceSpeaker`) makes it say it in that voice instead of its own. */
  | { kind: 'voice'; ids: number[]; line: number; speaker?: number }
  /** The new weapons and modules, on demand. `smoke` drops a volley of clouds round tile (x, y); the rest act on the listed units or buildings: `ion` holds a random module of each down for a few seconds, `rail` makes a railgun with a target fire at once, `fill` fills drone bays, `launch` and `recall` send the drones out and home. */
  | { kind: 'weapons'; action: DevWeaponAction; ids: number[]; x: number; y: number }
  /** Drop a new HQ pod for `owner` with tile (x, y) as the HQ's top-left tile: the pod falls, the starting units come out and the Builder queues the starting base. */
  | { kind: 'drop'; owner: number; x: number; y: number }
  /** Finish every construction site of an owner (-1 = everyone's) without paying for it. */
  | { kind: 'finish'; owner: number }
  /** Set fires: `ground` starts `count` fires scattered round tile (x, y); `burst` throws `count` fireballs all round it, like a dying flamethrower unit. */
  | { kind: 'fire'; x: number; y: number; mode: 'ground' | 'burst'; count: number }
  /** Paint terrain: every cell within `r` tiles of (x, y) without a building gets this signed elevation (above 0 rock of that height, 0 dry ground, below 0 liquid of that depth: -1..-2 shallow water, -3..-5 deep, -6..-8 lava, -9 void). */
  | { kind: 'terrain'; x: number; y: number; r: number; elevation: number }
  /** Stop or resume the simulation; the "disconnect" kind shows the waiting-for-a-player notice instead. */
  | { kind: 'pause'; mode: 'off' | 'dev' | 'disconnect' }
  /** Fix sunlight and wind at a level 0..100 for everyone, or -1 for the natural cycle; `sky` forces a `Sky` (0 dry, 1 rain, 2 storm, 3 heatwave, 4 dust, 5 mist), or -1 for natural; `intensity` 0..100 scales how strong all weather is (-1: full); `change` is how many seconds a change of weather takes, 0..120 (-1: the natural 15 to 45 s). */
  | { kind: 'weather'; sun: number; wind: number; sky: number; intensity: number; change: number }
  /** The level's own tunables, live: `time` is the second of the day cycle to jump to (0 sunrise, up to 119), or -1 for the natural start; `cycle` false holds the clock still; `lightMin` / `lightMax` hold the daylight itself to a range 0..100 (0 and 100: no limit); `unitCap` is the most units a player may own, 1..256. Sent to every client as `settings`. */
  | { kind: 'levelSettings'; time: number; cycle: boolean; lightMin: number; lightMax: number; unitCap: number }
  /** End the match now with the given outcome, for the sender's side. */
  | { kind: 'end'; outcome: DevOutcome }
  /** The sender is out: shows the defeat choice (spectate or leave) without ending the match. */
  | { kind: 'defeat' }
  /** Leave 10 seconds on whatever count is closing the match (paused or ended). */
  | { kind: 'closeSoon' }
  /** Let the normal victory check end the match again after a dev "end". */
  | { kind: 'reopen' }
  /** Mission (campaign levels only): start the trigger of this name now, whether or not it is armed. */
  | { kind: 'missionFire'; trigger: string }
  /** Mission: set an objective (by key) to `hidden`, `shown`, `done` or `failed`. */
  | { kind: 'missionObjective'; key: string; state: string }
  /** Mission: switch immunity from damage on or off for a faction slot of the level, or for every faction (slot -1). */
  | { kind: 'missionImmune'; slot: number; on: boolean }
  /** Mission: skip the cutscene that is on (as the player's Skip does), or end it at once (`end`). */
  | { kind: 'missionScene'; action: 'skip' | 'end' }
  /** Mission: the camera follows the unit nearest to a spot (tile coordinates) at a zoom in percent, as `follow` does; starts a running scene if none is on. */
  | { kind: 'missionFollow'; x: number; y: number; zoom: number; ticks: number }
  /** Mission: mark a spot (tile coordinates) as a point of interest, or clear every one. */
  | { kind: 'missionPoi'; action: 'add'; x: number; y: number }
  | { kind: 'missionPoi'; action: 'clear' }
  /** Mission: put a highlight (a 6 by 6 region round the spot) or an arrow at a spot (tile coordinates) on the map, or clear every overlay. */
  | { kind: 'missionOverlay'; action: 'region' | 'arrow'; x: number; y: number }
  | { kind: 'missionOverlay'; action: 'clear' }
  /** Mission: point at a part of the screen, as `point` does. */
  | { kind: 'missionPoint'; part: UiPart }
  /** Mission: send the client a visual effect (`effect` 0 explosion, 1 sparks, 2 smoke) at a spot, a sound (0 to 3), or a music track id (empty: usual music). */
  | { kind: 'missionCue'; cue: 'effect'; effect: number; x: number; y: number }
  | { kind: 'missionCue'; cue: 'sound'; sound: number }
  | { kind: 'missionCue'; cue: 'music'; track: string }
  /** Mission: set the level the campaign goes to after a win, as `next(...)` does: another level of the campaign by id, the end of the campaign, or the campaign's own order again. */
  | { kind: 'missionNext'; mode: 'level'; level: string }
  | { kind: 'missionNext'; mode: 'end' | 'default' }
  /** Mission: act as if the player had made choice `choice` (1 to 99), raising the script's PlayerChoice event. */
  | { kind: 'missionChoice'; choice: number }
  /** Mission: raise a hint banner with this text for `ticks` server ticks (0: the length follows the text), as the hint call does. */
  | { kind: 'missionHint'; text: string; ticks: number }
  /** Mission: raise an NPC comms message (`bottom`, `modal` or `critical`), as the comms call does; `portrait` is a safe image reference or empty (the CRT static shows). */
  | { kind: 'missionComms'; mode: 'bottom' | 'modal' | 'critical'; speaker: string; text: string; portrait: string; ticks: number }
  /** Mission: raise a choice prompt (2 to 4 options), as the ask calls do; the pick raises PlayerChoice. */
  | { kind: 'missionAsk'; prompt: string; options: string[] }
  /** Mission: the computer faction in this slot thinks again (`on`), stops thinking (`off`), or sends its idle fighters to tile (x, y) (`attack`). */
  | { kind: 'missionAi'; slot: number; action: 'on' | 'off' }
  | { kind: 'missionAi'; slot: number; action: 'attack'; x: number; y: number }
  /** Mission: hold the computer faction's attack waves back for `ticks` (what `aiNoAttack` does). */
  | { kind: 'missionAi'; slot: number; action: 'quiet'; ticks: number }
  /** Mission: spawn groups, as `spawn(..., group)` and the group calls do: `spawn` makes four Scouts for faction `slot` at tile (x, y); `order` attack-moves the group there; `hold`, `release` and `remove` act on it. */
  | { kind: 'missionGroup'; action: 'spawn' | 'order' | 'hold' | 'release' | 'remove'; group: number; slot: number; x: number; y: number };

export const DEV_WEAPON_ACTIONS = ['smoke', 'ion', 'rail', 'fill', 'launch', 'recall', 'spot'] as const;
export type DevWeaponAction = (typeof DEV_WEAPON_ACTIONS)[number];

export const DEV_LIMITS = { spawnCount: 50, removeRadius: 200, amount: 1_000_000, coordinate: 4096, damageIds: 500, paintRadius: 20 } as const;

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const inRange = (v: unknown, lo: number, hi: number): v is number => isInt(v) && v >= lo && v <= hi;
const isTile = (v: unknown): v is number => inRange(v, 0, DEV_LIMITS.coordinate);

/** Validates a dev command from a socket; null if malformed. */
export function parseDevCommand(raw: unknown): DevCommand | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const m = raw as Record<string, unknown>;
  switch (m.kind) {
    case 'fog':
      return typeof m.on === 'boolean' ? { kind: 'fog', on: m.on } : null;
    case 'spawn':
      if (!inRange(m.owner, 0, 1_000_000) || typeof m.template !== 'string' || m.template.length > 64) return null;
      if (!isTile(m.x) || !isTile(m.y) || !inRange(m.count, 1, DEV_LIMITS.spawnCount)) return null;
      return { kind: 'spawn', owner: m.owner, template: m.template, x: m.x, y: m.y, count: m.count };
    case 'field':
      if (!isTile(m.x) || !isTile(m.y) || !inRange(m.amount, 1, 0xffff)) return null;
      return { kind: 'field', x: m.x, y: m.y, amount: m.amount };
    case 'drop':
      if (!inRange(m.owner, 1, 1_000_000) || !isTile(m.x) || !isTile(m.y)) return null;
      return { kind: 'drop', owner: m.owner, x: m.x, y: m.y };
    case 'give':
      if (!inRange(m.owner, 0, 1_000_000) || !inRange(m.amount, 1, DEV_LIMITS.amount)) return null;
      return { kind: 'give', owner: m.owner, amount: m.amount };
    case 'remove': {
      const scope = m.scope as Record<string, unknown> | null;
      if (!isTile(m.x) || !isTile(m.y) || !inRange(m.r, 1, DEV_LIMITS.removeRadius) || !inRange(m.owner, -1, 1_000_000)) return null;
      if (typeof scope !== 'object' || scope === null) return null;
      return { kind: 'remove', x: m.x, y: m.y, r: m.r, owner: m.owner, scope: { units: scope.units === true, buildings: scope.buildings === true, resources: scope.resources === true } };
    }
    case 'clear':
      return inRange(m.owner, 0, 1_000_000) ? { kind: 'clear', owner: m.owner } : null;
    case 'fire':
      if (!isTile(m.x) || !isTile(m.y) || (m.mode !== 'ground' && m.mode !== 'burst') || !inRange(m.count, 1, 40)) return null;
      return { kind: 'fire', x: m.x, y: m.y, mode: m.mode, count: m.count };
    case 'terrain':
      if (!isTile(m.x) || !isTile(m.y) || !inRange(m.r, 0, DEV_LIMITS.paintRadius) || !inRange(m.elevation, -9, 9)) return null;
      return { kind: 'terrain', x: m.x, y: m.y, r: m.r, elevation: m.elevation };
    case 'damage':
      if (!Array.isArray(m.ids) || m.ids.length > DEV_LIMITS.damageIds || !m.ids.every((id) => inRange(id, 0, 1_000_000)) || !inRange(m.amount, 1, DEV_LIMITS.amount)) return null;
      return { kind: 'damage', ids: m.ids as number[], amount: m.amount };
    case 'voice':
      if (!Array.isArray(m.ids) || m.ids.length > DEV_LIMITS.damageIds || !m.ids.every((id) => inRange(id, 0, 1_000_000)) || !inRange(m.line, 1, 64)) return null;
      if (m.speaker !== undefined && !inRange(m.speaker, 1, VOICE_SPEAKER_NAMES.length - 1)) return null;
      return m.speaker === undefined ? { kind: 'voice', ids: m.ids as number[], line: m.line } : { kind: 'voice', ids: m.ids as number[], line: m.line, speaker: m.speaker as number };
    case 'weapons':
      if (typeof m.action !== 'string' || !(DEV_WEAPON_ACTIONS as readonly string[]).includes(m.action) || !isTile(m.x) || !isTile(m.y)) return null;
      if (!Array.isArray(m.ids) || m.ids.length > DEV_LIMITS.damageIds || !m.ids.every((id) => inRange(id, 0, 1_000_000))) return null;
      return { kind: 'weapons', action: m.action as DevWeaponAction, ids: m.ids as number[], x: m.x, y: m.y };
    case 'heal':
    case 'finish':
      return inRange(m.owner, -1, 1_000_000) ? { kind: m.kind, owner: m.owner } : null;
    case 'pause':
      return m.mode === 'off' || m.mode === 'dev' || m.mode === 'disconnect' ? { kind: 'pause', mode: m.mode } : null;
    case 'weather':
      return inRange(m.sun, -1, 100) && inRange(m.wind, -1, 100) && inRange(m.sky, -1, 5) && inRange(m.intensity, -1, 100) && inRange(m.change, -1, 120) ? { kind: 'weather', sun: m.sun, wind: m.wind, sky: m.sky, intensity: m.intensity, change: m.change } : null;
    case 'levelSettings':
      return inRange(m.time, -1, 119) && typeof m.cycle === 'boolean' && inRange(m.lightMin, 0, 100) && inRange(m.lightMax, 0, 100) && inRange(m.unitCap, 1, 256)
        ? { kind: 'levelSettings', time: m.time, cycle: m.cycle, lightMin: m.lightMin, lightMax: m.lightMax, unitCap: m.unitCap }
        : null;
    case 'end':
      return typeof m.outcome === 'string' && (DEV_OUTCOMES as readonly string[]).includes(m.outcome) ? { kind: 'end', outcome: m.outcome as DevOutcome } : null;
    case 'closeSoon':
    case 'defeat':
    case 'reopen':
      return { kind: m.kind };
    case 'missionFire':
      return typeof m.trigger === 'string' && m.trigger.length > 0 && m.trigger.length <= 32 ? { kind: 'missionFire', trigger: m.trigger } : null;
    case 'missionObjective':
      return typeof m.key === 'string' && m.key.length > 0 && m.key.length <= 32 && typeof m.state === 'string' && ['hidden', 'shown', 'done', 'failed'].includes(m.state) ? { kind: 'missionObjective', key: m.key, state: m.state } : null;
    case 'missionScene':
      return m.action === 'skip' || m.action === 'end' ? { kind: 'missionScene', action: m.action } : null;
    case 'missionFollow':
      return inRange(m.x, 0, 4096) && inRange(m.y, 0, 4096) && inRange(m.zoom, 0, 800) && inRange(m.ticks, 0, 600) && Number.isInteger(m.ticks)
        ? { kind: 'missionFollow', x: m.x, y: m.y, zoom: m.zoom, ticks: m.ticks }
        : null;
    case 'missionPoi':
      if (m.action === 'clear') return { kind: 'missionPoi', action: 'clear' };
      return m.action === 'add' && inRange(m.x, 0, 4096) && inRange(m.y, 0, 4096) ? { kind: 'missionPoi', action: 'add', x: m.x, y: m.y } : null;
    case 'missionOverlay':
      if (m.action === 'clear') return { kind: 'missionOverlay', action: 'clear' };
      return (m.action === 'region' || m.action === 'arrow') && inRange(m.x, 0, 4096) && inRange(m.y, 0, 4096) ? { kind: 'missionOverlay', action: m.action, x: m.x, y: m.y } : null;
    case 'missionPoint': {
      const part = UI_PARTS.find((p) => p === m.part);
      return part ? { kind: 'missionPoint', part } : null;
    }
    case 'missionCue':
      if (m.cue === 'effect') return inRange(m.effect, 0, 2) && inRange(m.x, 0, 4096) && inRange(m.y, 0, 4096) ? { kind: 'missionCue', cue: 'effect', effect: m.effect, x: m.x, y: m.y } : null;
      if (m.cue === 'sound') return inRange(m.sound, 0, 3) ? { kind: 'missionCue', cue: 'sound', sound: m.sound } : null;
      return m.cue === 'music' && typeof m.track === 'string' && m.track.length <= 80 ? { kind: 'missionCue', cue: 'music', track: m.track } : null;
    case 'missionAi':
      if (!inRange(m.slot, 1, 8)) return null;
      if (m.action === 'on' || m.action === 'off') return { kind: 'missionAi', slot: m.slot, action: m.action };
      if (m.action === 'quiet') return isInt(m.ticks) && inRange(m.ticks, 0, 36_000) ? { kind: 'missionAi', slot: m.slot, action: 'quiet', ticks: m.ticks } : null;
      return m.action === 'attack' && inRange(m.x, 0, 4096) && inRange(m.y, 0, 4096) ? { kind: 'missionAi', slot: m.slot, action: 'attack', x: m.x, y: m.y } : null;
    case 'missionGroup':
      return (m.action === 'spawn' || m.action === 'order' || m.action === 'hold' || m.action === 'release' || m.action === 'remove') && isInt(m.group) && inRange(m.group, 1, 8) && isInt(m.slot) && inRange(m.slot, 1, 8) && inRange(m.x, 0, 4096) && inRange(m.y, 0, 4096)
        ? { kind: 'missionGroup', action: m.action, group: m.group, slot: m.slot, x: m.x, y: m.y }
        : null;
    case 'missionHint':
      return typeof m.text === 'string' && m.text.length > 0 && m.text.length <= 400 && inRange(m.ticks, 0, 6000) && Number.isInteger(m.ticks) ? { kind: 'missionHint', text: m.text, ticks: m.ticks } : null;
    case 'missionComms':
      return (m.mode === 'bottom' || m.mode === 'modal' || m.mode === 'critical') && typeof m.speaker === 'string' && m.speaker.length <= 48 && typeof m.text === 'string' && m.text.length > 0 && m.text.length <= 400 && typeof m.portrait === 'string' && (m.portrait === '' || cleanPortrait(m.portrait) !== undefined) && Number.isInteger(m.ticks) && inRange(m.ticks, 0, 6000)
        ? { kind: 'missionComms', mode: m.mode, speaker: m.speaker, text: m.text, portrait: m.portrait, ticks: m.ticks }
        : null;
    case 'missionAsk':
      return typeof m.prompt === 'string' && m.prompt.length > 0 && m.prompt.length <= 400 && Array.isArray(m.options) && m.options.length >= 2 && m.options.length <= 4 && m.options.every((o: unknown) => typeof o === 'string' && o.length > 0 && o.length <= 60)
        ? { kind: 'missionAsk', prompt: m.prompt, options: [...m.options] as string[] }
        : null;
    case 'missionNext':
      if (m.mode === 'end' || m.mode === 'default') return { kind: 'missionNext', mode: m.mode };
      return m.mode === 'level' && typeof m.level === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(m.level) ? { kind: 'missionNext', mode: 'level', level: m.level } : null;
    case 'missionChoice':
      return inRange(m.choice, 1, 99) && Number.isInteger(m.choice) ? { kind: 'missionChoice', choice: m.choice } : null;
    case 'missionImmune':
      return inRange(m.slot, -1, 8) && typeof m.on === 'boolean' ? { kind: 'missionImmune', slot: m.slot, on: m.on } : null;
    default:
      return null;
  }
}
