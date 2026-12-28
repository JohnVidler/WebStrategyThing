#!/usr/bin/env node
// `npm run voice -- <args>`: runs generate.py with the venv's Python (Windows or POSIX layout).
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const python = ['Scripts/python.exe', 'bin/python'].map((p) => resolve(here, '.venv', p)).find(existsSync);
if (!python) {
  console.error('No tools/voice/.venv yet: follow the one-time setup in tools/voice/README.md');
  process.exit(1);
}
// `npm run voice:tutorial` passes `tutorial`: records and installs the tutorial's lines.
// `npm run voice:units` passes `units`: records and installs the unit voices and match alerts.
// `npm run voice:chatter` passes `chatter`: records and installs the background radio chatter.
// `npm run voice:install` passes `install`: copy the clips into assets/core/sound and write their manifest entries.
const [first, ...rest] = process.argv.slice(2);
const [script, args] = first === 'install' ? ['install.py', rest] : first === 'tutorial' ? ['tutorial.py', rest] : first === 'units' ? ['units.py', rest] : first === 'chatter' ? ['chatter.py', rest] : ['generate.py', process.argv.slice(2)];
const r = spawnSync(python, [resolve(here, script), ...args], { stdio: 'inherit' });
process.exit(r.status ?? 1);
