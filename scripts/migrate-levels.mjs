// One-off: rewrites campaign map files from the old (v1) format to the level document (v2).
// Run from the repo root with `npx tsx scripts/migrate-levels.mjs [campaigns-dir]`. Files that are already v2 are left alone.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { migrateV1, serialiseLevel } from '../packages/engine/src/index.ts';

const dir = resolve(process.argv[2] ?? 'campaigns');
let failed = 0;
for (const campaign of (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory())) {
  const maps = resolve(dir, campaign.name, 'maps');
  let files = [];
  try {
    files = (await readdir(maps)).filter((f) => f.endsWith('.json'));
  } catch {
    continue;
  }
  for (const file of files) {
    const path = resolve(maps, file);
    const json = JSON.parse(await readFile(path, 'utf8'));
    if (json.format === 'wst-level') {
      console.log(`${campaign.name}/${file}: already v2`);
      continue;
    }
    const result = migrateV1(json);
    if (!result.doc) {
      failed++;
      console.error(`${campaign.name}/${file}: ${result.errors.join('; ')}`);
      continue;
    }
    for (const w of result.warnings) console.warn(`${campaign.name}/${file}: ${w}`);
    await writeFile(path, serialiseLevel(result.doc));
    console.log(`${campaign.name}/${file}: migrated (${result.doc.objects.length} objects, ${result.doc.features.length} features)`);
  }
}
process.exit(failed ? 1 : 0);
