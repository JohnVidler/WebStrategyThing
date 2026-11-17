/** Science-fiction robots and machine minds that computer players are named after (each at most 16 characters). */
export const BOT_NAMES: readonly string[] = [
  'HAL 9000', 'GLaDOS', 'Skynet', 'R2-D2', 'C-3PO', 'Marvin', 'Bender', 'WALL-E', 'EVE', 'Data',
  'Lore', 'Robby', 'Gort', 'Optimus', 'Megatron', 'Bishop', 'Ash', 'Call', 'Johnny 5', 'Daneel',
  'Giskard', 'Tik-Tok', 'Gigolo Joe', 'David', 'Sonny', 'VIKI', 'Ava', 'Samantha', 'Wintermute', 'Neuromancer',
  'Mother', 'Holly', 'Kryten', 'Orac', 'Zen', 'Slave', 'K-9', 'Cylon Centurion', 'Number Six', 'Cortana',
  'SHODAN', 'AM', 'Colossus', 'Proteus', 'Deep Thought', 'Eddie', 'Gerty', 'TARS', 'CASE', 'KITT',
  'Mechagodzilla', 'Ultron', 'Vision', 'JARVIS', 'FRIDAY', 'Baymax', 'Chappie', 'Metal Gear', 'MCP', 'Clu',
  'Tron', 'Max Headroom', 'Twiki', 'Dr. Theopolis', 'Rosie', 'Roy Batty', 'Pris', 'Tachikoma', 'Astro Boy', 'Bumblebee',
  'Iron Giant', 'Terminator', 'T-1000', 'The Architect', 'Agent Smith', 'Deckard', 'Mu-TH-UR', 'Auto', 'Ratchet', 'Bishop-2',
];

/**
 * A random name from `BOT_NAMES` that is not in `taken` (compared ignoring case).
 * If every name is taken, a numbered one ("Bot 3") is used instead.
 */
export function pickBotName(taken: Iterable<string>, random: () => number = Math.random): string {
  const used = new Set<string>();
  for (const name of taken) used.add(name.toLowerCase());
  const free = BOT_NAMES.filter((n) => !used.has(n.toLowerCase()));
  if (free.length) return free[Math.min(free.length - 1, Math.floor(random() * free.length))];
  let n = 1;
  while (used.has(`bot ${n}`)) n++;
  return `Bot ${n}`;
}
