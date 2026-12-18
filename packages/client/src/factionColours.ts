/*
 * Faction colours on the map: a level gives each faction a colour, the server sends them by owner id with the welcome
 * message, and the level editor builds the same table from its document. Pure helpers; the renderer holds the table.
 */

/** Wire form: owner id to 0xRRGGBB. */
export type ColourTable = Record<number, number>;

/** Reads a `welcome.colours` field, dropping anything malformed (owner ids 0 to 64, colours 0 to 0xffffff). */
export function readColours(raw: unknown): Map<number, number> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out = new Map<number, number>();
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const owner = Number(k);
    if (out.size >= 64) break;
    if (Number.isInteger(owner) && owner >= 0 && owner <= 64 && typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 0xffffff) out.set(owner, v);
  }
  return out.size ? out : undefined;
}

/** The colour table of a level: faction slot to owner id (`owners`, as the built world has it; the identity when missing) to the faction's colour. */
export function levelColours(factions: readonly { slot: number; colour: number }[], owners?: ReadonlyMap<number, number>): ColourTable {
  const out: ColourTable = {};
  for (const f of factions) out[owners?.get(f.slot) ?? f.slot] = f.colour;
  return out;
}
