import { PART_LIST, type PartDef, type PartSlot } from '@wst/engine';

/** Module palette groups, in display order. Chassis are split into unit bodies and building frames. Shared by the Designer's catalogue and the level editor's part limits. */
export const PART_CATEGORIES: { title: string; match: (p: PartDef) => boolean }[] = [
  { title: 'Unit bodies', match: (p) => p.slot === 'chassis' && !p.structure },
  { title: 'Building frames', match: (p) => p.slot === 'chassis' && p.structure === true },
  { title: 'Compute', match: (p) => p.slot === 'cpu' || p.slot === 'memory' },
  { title: 'Movement', match: (p) => p.slot === 'motor' },
  { title: 'Weapons & armour', match: (p) => p.slot === 'weapon' || p.slot === 'armor' || p.slot === 'shield' || p.slot === 'smoke' || p.slot === 'defence' },
  { title: 'Sensors, radar & lights', match: (p) => p.slot === 'sensor' || p.slot === 'radar' || p.slot === 'light' },
  { title: 'Radio & laser links', match: (p) => p.slot === 'comms' },
  { title: 'Industry', match: (p) => (['cargo', 'builder', 'repair', 'factory', 'depot', 'hangar'] as PartSlot[]).includes(p.slot) },
  { title: 'Power', match: (p) => (['battery', 'charger', 'generator', 'antenna'] as PartSlot[]).includes(p.slot) },
];

/** The catalogue as the Designer groups it: each group with the parts that fall in it (a part in no group is left out, as in the Designer). */
export function groupedParts(): { title: string; parts: PartDef[] }[] {
  return PART_CATEGORIES.map((c) => ({ title: c.title, parts: PART_LIST.filter(c.match) }));
}
