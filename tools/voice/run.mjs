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
const r = spawnSync(python, [resolve(here, 'generate.py'), ...process.argv.slice(2)], { stdio: 'inherit' });
process.exit(r.status ?? 1);
