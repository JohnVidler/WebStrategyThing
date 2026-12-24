import type { ConfigField } from './events';
import { VOICE_CHANCE_NAMES, VOICE_SPEAKER_CONSTS } from '../game/voice';
import { hostBlocks } from './blocks';
import { hostEvents } from './events';
import type { FlowHost } from './host';
import { FlowError, type ConfigValue } from './ir';

/** Named constants shown (and accepted) for an event setting, by `Event.field`. */
export const CONFIG_NAMES: Readonly<Record<string, readonly string[]>> = {
  'Detected.watch': ['ENEMY', 'RESOURCE', 'DAMAGED_ALLY', 'MISSILE', 'FLIER', 'AIR'],
  'Detected.sort': ['NEAREST', 'WEAKEST', 'STRONGEST', 'MOST_DAMAGED'],
  'Order.types': ['MOVE', 'ATTACK', 'HARVEST', 'DOCK', 'STOP', 'CHARGE', 'BUILD', 'SUPPLY', 'REPAIR'],
  'Order.from': ['FROM_PLAYER', 'FROM_BUILDING'],
  'Order.urgent': ['QUEUE', 'REPLACE'],
  'TakeOrders.types': ['MOVE', 'STOP', 'CHARGE'],
  'TakeOrders.urgent': ['QUEUE', 'REPLACE'],
  'EngageEnemies.watch': ['ENEMY', 'RESOURCE', 'DAMAGED_ALLY', 'MISSILE', 'FLIER', 'AIR'],
  'VoiceLines.hit': VOICE_CHANCE_NAMES,
  'VoiceLines.badlyHurt': VOICE_CHANCE_NAMES,
  'VoiceLines.death': VOICE_CHANCE_NAMES,
  'VoiceLines.spawn': VOICE_CHANCE_NAMES,
  'VoiceLines.flat': VOICE_CHANCE_NAMES,
  'VoiceLines.revived': VOICE_CHANCE_NAMES,
  'VoiceLines.idle': VOICE_CHANCE_NAMES,
  'VoiceLines.kill': VOICE_CHANCE_NAMES,
  'VoiceCharacter.speaker': VOICE_SPEAKER_CONSTS,
  'Message.link': ['RADIO', 'LASER'],
  'Visitor.reasons': ['PRODUCED', 'DOCKED'],
};

/** One entry in a setting's drop-down: `text` is what the text editor accepts for it (a constant such as MOVE, or a number), `label` what the graph editor shows. */
export interface ConfigChoice {
  readonly text: string;
  readonly label: string;
}

const KINDS: readonly ConfigChoice[] = [
  { text: 'ENEMY', label: 'Enemy (any unit or building)' },
  { text: 'RESOURCE', label: 'Resource field' },
  { text: 'DAMAGED_ALLY', label: 'Damaged ally' },
  { text: 'MISSILE', label: 'Enemy missile' },
  { text: 'FLIER', label: 'Enemy flier' },
  { text: 'AIR', label: 'Missile or flier' },
];
const POLICY: readonly ConfigChoice[] = [
  { text: 'QUEUE', label: 'Queue: wait their turn' },
  { text: 'REPLACE', label: 'Replace: drop the plan' },
];
const YES_NO = (yes: string, no: string): readonly ConfigChoice[] => [{ text: '0', label: no }, { text: '1', label: yes }];
const VOICE_ON_OFF = YES_NO('Yes: answers orders and says when it is done', 'No: silent');
const VOICE_CHANCES: readonly ConfigChoice[] = VOICE_CHANCE_NAMES.map((text, i) => ({ text, label: ['Usual for this line', 'Always', 'Frequently (75%)', 'Often (50%)', 'Sometimes (30%)', 'Occasionally (15%)', 'Rarely (5%)', 'Never'][i] }));

/**
 * The drop-downs (single choice) and tick lists (a setting that holds several, `ints`) of the graph editor, by
 * `Event.field`. Every setting that is really a choice from a fixed set belongs here, so it is never typed as a bare
 * number. The same names are accepted when typed (`CONFIG_NAMES`).
 */
export const CONFIG_CHOICES: Readonly<Record<string, readonly ConfigChoice[]>> = {
  'Detected.watch': KINDS,
  'EngageEnemies.watch': KINDS,
  'Detected.sort': [
    { text: 'NEAREST', label: 'Nearest first' },
    { text: 'WEAKEST', label: 'Fewest hit points first' },
    { text: 'STRONGEST', label: 'Most hit points first' },
    { text: 'MOST_DAMAGED', label: 'Most damaged first' },
  ],
  'Order.types': [
    { text: 'MOVE', label: 'Move' },
    { text: 'ATTACK', label: 'Attack' },
    { text: 'HARVEST', label: 'Harvest' },
    { text: 'DOCK', label: 'Dock' },
    { text: 'STOP', label: 'Stop' },
    { text: 'CHARGE', label: 'Charge' },
    { text: 'BUILD', label: 'Build' },
    { text: 'SUPPLY', label: 'Supply' },
    { text: 'REPAIR', label: 'Repair' },
  ],
  'TakeOrders.types': [
    { text: 'MOVE', label: 'Move' },
    { text: 'STOP', label: 'Stop' },
    { text: 'CHARGE', label: 'Charge' },
  ],
  'Order.from': [
    { text: '0', label: 'Anyone' },
    { text: 'FROM_PLAYER', label: 'The player' },
    { text: 'FROM_BUILDING', label: 'A building' },
    { text: 'FROM_PLAYER | FROM_BUILDING', label: 'The player or a building' },
  ],
  'Order.urgent': POLICY,
  'TakeOrders.urgent': POLICY,
  'Message.link': [
    { text: '0', label: 'Either' },
    { text: 'RADIO', label: 'Radio' },
    { text: 'LASER', label: 'Laser' },
  ],
  'Visitor.reasons': [
    { text: 'PRODUCED', label: 'Produced here' },
    { text: 'DOCKED', label: 'Docked here' },
  ],
  'Button.aim': YES_NO('Yes: the player picks a point or unit', 'No: acts at once'),
  'EngageEnemies.orders': YES_NO('Yes: obeys ATTACK orders (units)', 'No: a turret'),
  'VoiceCharacter.speaker': VOICE_SPEAKER_CONSTS.map((text) => ({ text, label: text.slice(6).charAt(0) + text.slice(7).toLowerCase() })),
  'VoiceLines.hit': VOICE_CHANCES,
  'VoiceLines.badlyHurt': VOICE_CHANCES,
  'VoiceLines.death': VOICE_CHANCES,
  'VoiceLines.spawn': VOICE_CHANCES,
  'VoiceLines.flat': VOICE_CHANCES,
  'VoiceLines.revived': VOICE_CHANCES,
  'VoiceLines.idle': VOICE_CHANCES,
  'VoiceLines.kill': VOICE_CHANCES,
  'TakeOrders.voice': VOICE_ON_OFF,
  'RechargeWhenLow.voice': YES_NO('Yes: says it is low on energy', 'No: silent'),
  'Resupply.voice': YES_NO('Yes: says it is out of ammunition', 'No: silent'),
  'ReviveFlatUnits.voice': VOICE_ON_OFF,
  'HarvestLoop.voice': VOICE_ON_OFF,
  'BuildJobs.voice': VOICE_ON_OFF,
  'RepairJobs.voice': VOICE_ON_OFF,
  'EngageEnemies.voice': VOICE_ON_OFF,
};

/** The fixed set a setting is chosen from, or undefined if it is a free number or text. */
export function configChoices(event: string, field: ConfigField): readonly ConfigChoice[] | undefined {
  return CONFIG_CHOICES[`${event}.${field.name}`];
}

/** One number of a setting, by its constant's name where it has one. */
export function configNumberText(event: string, field: string, n: number, host: FlowHost): string {
  const names = CONFIG_NAMES[`${event}.${field}`];
  if (!names) return String(n);
  const hit = names.find((nm) => host.constants.get(nm) === n);
  if (hit) return hit;
  if (field === 'from' && n === 3) return 'FROM_PLAYER | FROM_BUILDING';
  return String(n);
}

/** A setting as the editors show it: `6`, `ENEMY, RESOURCE` (a list, without brackets) or the text itself. */
export function configToText(event: string, field: ConfigField, value: ConfigValue | undefined, host: FlowHost): string {
  const v = value ?? field.default;
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return configNumberText(event, field.name, v, host);
  return (v as readonly number[]).map((n) => configNumberText(event, field.name, n, host)).join(', ');
}

const evalToken = (token: string, host: FlowHost): number | undefined => {
  const t = token.trim();
  if (/^-?\d+$/.test(t)) return Number(t);
  if (host.constants.has(t)) return host.constants.get(t);
  return undefined;
};

/** A number or constants joined by `|` (as `from: FROM_PLAYER | FROM_BUILDING`). */
const evalNumber = (text: string, host: FlowHost): number | undefined => {
  let total = 0;
  for (const part of text.split('|')) {
    const v = evalToken(part, host);
    if (v === undefined) return undefined;
    total |= v;
  }
  return total;
};

/** Reads what a player typed into a setting. Throws FlowError saying what is wrong. */
export function configFromText(event: string, field: ConfigField, text: string, host: FlowHost): ConfigValue {
  if (!hostEvents(host).byName.has(event) && !hostBlocks(host).byName.has(event)) throw new FlowError(`Unknown event ${event}`);
  if (field.type === 'string') return text;
  if (field.type === 'ints') {
    const items = text.split(',').map((s) => s.trim()).filter(Boolean);
    const out: number[] = [];
    for (const item of items) {
      const v = evalNumber(item, host);
      if (v === undefined) throw new FlowError(`'${item}' is not a number or a constant such as MOVE`);
      out.push(v);
    }
    return out;
  }
  const v = evalNumber(text, host);
  if (v === undefined) throw new FlowError(`'${text.trim()}' is not a number or a constant`);
  if (field.min !== undefined && v < field.min) throw new FlowError(`${field.name} must be at least ${field.min}`);
  if (field.max !== undefined && v > field.max) throw new FlowError(`${field.name} must be at most ${field.max}`);
  return v;
}
