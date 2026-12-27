// Builds the new tutorial's levels: `npx tsx scripts/build-tutorial.mjs` writes campaigns/training/maps/<id>.json from each
// scripts/tutorial/m<n>.mjs, with the lengths of the recordings in scripts/tutorial/voices.json (see tools/voice/README.md).
// `--lines <file>` writes the spoken lines for tools/voice/tutorial.py instead. `--only <n>` does one mission.
// Running it again gives the same files.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseLevel, serialiseLevel } from '../packages/engine/src/index.ts';
import { voiceTag } from './tutorial/lib.mjs';

const here = resolve(import.meta.dirname, 'tutorial');
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const only = arg('--only');
const files = readdirSync(here).filter((f) => (only ? f === `m${only}.mjs` : /^m\d+\.mjs$/.test(f))).sort();
const missions = [];
for (const f of files) missions.push((await import(pathToFileURL(resolve(here, f)).href)).default);

const lines = arg('--lines');
if (lines) {
  const out = missions.flatMap((m) => Object.entries(m.lines).filter(([, l]) => l.who).map(([key, l]) => ({ id: `m${m.n}-${key}`, campaign: 'training', level: m.id, tag: voiceTag(m.n, key), who: l.who, delivery: l.delivery, text: l.text })));
  writeFileSync(lines, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`${out.length} spoken lines`);
} else {
  const heard = resolve(here, 'voices.json');
  const voices = existsSync(heard) ? JSON.parse(readFileSync(heard, 'utf8')) : {};
  for (const m of missions) {
    // Through the parser and the engine's own writer, so the file is exactly what the game would write.
    const parsed = parseLevel(m.doc(voices));
    const problems = [...parsed.errors, ...parsed.warnings];
    if (!parsed.doc || problems.length) throw new Error(`${m.id}: ${problems.join('; ')}`);
    const text = serialiseLevel(parsed.doc);
    if (serialiseLevel(parseLevel(JSON.parse(text)).doc) !== text) throw new Error(`${m.id}: not canonical`);
    writeFileSync(resolve('campaigns/training/maps', `${m.id}.json`), text);
    const spoken = Object.entries(m.lines).filter(([, l]) => l.who);
    const silent = spoken.filter(([key]) => !parsed.doc.strings[key].voice).map(([key]) => key);
    console.log(`${m.id}: ${spoken.length} spoken lines${silent.length ? `, no recording for ${silent.join(', ')}` : ', all recorded'}`);
  }
}
