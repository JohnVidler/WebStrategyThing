#!/usr/bin/env node
// assets/core holds redistributable (CC0) files, committed with the repository. assets/licensed holds files whose
// licence forbids redistribution: only its manifests are committed. assets.lock.json lists every file the manifests
// name, with its tier, source page, licence, size and SHA-256.
//
//   node scripts/assets.mjs check        list what is missing or does not match the lock (exit 1 if any missing)
//   node scripts/assets.mjs fetch        download missing files that have a `download` URL, verify the hash
//   node scripts/assets.mjs lock         rebuild the lock from the manifests and the files present
//                                        (keeps existing `download` URLs; only hashes files you have)
//
// Folders: ./assets/<core|licensed>/<sound|music>, or ASSETS_DIR for the root (the server reads the same variable).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LOCK = resolve(root, 'assets.lock.json');
const ASSETS = resolve(process.env.ASSETS_DIR ?? resolve(root, 'assets'));
const KINDS = { sound: 'sound_manifest.json', music: 'music_manifest.json' };
const TIERS = ['core', 'licensed'];
const dirOf = (tier, kind) => resolve(ASSETS, tier, kind);
const MAX_BYTES = 200 * 1024 * 1024;

const readJson = (p, fallback) => {
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch {
    return fallback;
  }
};
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const keyOf = (e) => `${e.tier}/${e.kind}/${e.file}`;
const pathOf = (e) => resolve(dirOf(e.tier, e.kind), e.file);

/** Whether a listed name stays inside its folder. */
const inside = (name) => !/[\\\0]|^[a-z]:/i.test(name) && name.split('/').every((part) => part !== '' && part !== '.' && part !== '..');

/** A manifest's `filename` as a name in its folder: sound keeps its subfolders (`voice-x/y/z.mp3`), music is flat. */
function nameOf(kind, filename) {
  const path = filename.replaceAll('\\', '/');
  return kind === 'sound' ? path.replace(/^(\.\/)?(sound\/)?/, '') : basename(path);
}

function loadLock() {
  const lock = readJson(LOCK, { files: [] });
  return Array.isArray(lock.files) ? lock.files : [];
}

/** Audio entries named by the manifests, as lock-shaped records (no hash). */
function manifestEntries() {
  const out = [];
  for (const tier of TIERS) {
    for (const [kind, manifest] of Object.entries(KINDS)) {
      for (const item of readJson(resolve(dirOf(tier, kind), manifest), [])) {
        if (typeof item?.filename !== 'string') continue;
        const file = nameOf(kind, item.filename);
        if (!inside(file)) {
          console.warn(`skipped  ${tier}/${kind}: "${item.filename}" is not a path inside the folder`);
          continue;
        }
        out.push({
          tier,
          kind,
          file,
          page: item.url ?? '',
          license: item.license ?? item.License ?? '',
        });
      }
    }
  }
  return out;
}

function status(e) {
  const p = pathOf(e);
  if (!existsSync(p)) return 'missing';
  if (!e.sha256) return 'unlocked';
  return sha256(readFileSync(p)) === e.sha256 ? 'ok' : 'changed';
}

function check() {
  const lock = loadLock();
  const known = new Set(lock.map(keyOf));
  let missing = 0;
  for (const e of lock) {
    const s = status(e);
    if (s === 'ok') continue;
    if (s === 'missing') missing++;
    const how = e.download ? 'run `npm run assets:fetch`' : `download by hand from ${e.page || '(no page recorded)'}`;
    console.log(`${s.padEnd(8)} ${keyOf(e)}${s === 'missing' ? `  (${how}; licence: ${e.license || 'unknown'})` : ''}`);
  }
  for (const m of manifestEntries()) {
    if (!known.has(keyOf(m))) console.log(`unlisted ${keyOf(m)}  (in a manifest but not in assets.lock.json; run \`npm run assets:lock\`)`);
  }
  const total = lock.length;
  console.log(`${total - missing} of ${total} files present. The server runs without the rest; their entries are skipped.`);
  return missing ? 1 : 0;
}

async function fetchMissing() {
  let failed = 0;
  for (const e of loadLock()) {
    if (status(e) !== 'missing' || !inside(e.file)) continue;
    if (!e.download) {
      console.log(`manual   ${keyOf(e)}  download by hand from ${e.page || '(no page recorded)'} into ${dirOf(e.tier, e.kind)}`);
      continue;
    }
    try {
      const res = await fetch(e.download, { redirect: 'follow', signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > MAX_BYTES) throw new Error('file is larger than expected');
      if (e.sha256 && sha256(buf) !== e.sha256) throw new Error('hash does not match the lock (upstream file changed?)');
      mkdirSync(dirname(pathOf(e)), { recursive: true });
      writeFileSync(pathOf(e), buf);
      console.log(`fetched  ${keyOf(e)}`);
    } catch (err) {
      failed++;
      console.warn(`FAILED   ${keyOf(e)}: ${err.message}. Download by hand from ${e.page}`);
    }
  }
  // A failed download is a warning, not a build failure: the server runs without the file.
  console.log(failed ? `${failed} download(s) failed (see above).` : 'Done.');
  return 0;
}

function lock() {
  const old = new Map(loadLock().map((e) => [keyOf(e), e]));
  const files = [];
  for (const m of manifestEntries()) {
    const prev = old.get(keyOf(m));
    const entry = { ...m, download: prev?.download ?? null, sha256: prev?.sha256 ?? null, bytes: prev?.bytes ?? null };
    const p = pathOf(entry);
    if (existsSync(p) && statSync(p).isFile()) {
      const buf = readFileSync(p);
      entry.sha256 = sha256(buf);
      entry.bytes = buf.length;
    }
    files.push(entry);
  }
  files.sort((a, b) => keyOf(a).localeCompare(keyOf(b)));
  const note =
    'Audio files are not in the repository (licences forbid redistributing them). Rebuild with `npm run assets:lock`; see design-docs/engineering/deployment.md.';
  writeFileSync(LOCK, JSON.stringify({ note, files }, null, 2) + '\n');
  const unhashed = files.filter((e) => !e.sha256).length;
  console.log(`Wrote ${LOCK} (${files.length} files${unhashed ? `, ${unhashed} without a hash because the file is not here` : ''}).`);
  return 0;
}

const cmd = process.argv[2];
const run = { check, fetch: fetchMissing, lock }[cmd];
if (!run) {
  console.error('Usage: node scripts/assets.mjs check | fetch | lock');
  process.exit(2);
}
process.exit(await run());
