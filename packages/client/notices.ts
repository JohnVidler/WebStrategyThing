/**
 * Writes `third-party-notices.txt`, the licence text of every third-party package in the client (linked from the
 * Credits screen). A build lists exactly the packages that ended up in the bundle; the dev server, which has no
 * bundle, lists everything the client depends on.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';

export const NOTICES_FILE = 'third-party-notices.txt';

const MODULES = resolve(import.meta.dirname, '../../node_modules');

/** Used only for a package that ships no licence file of its own. */
const STANDARD: Record<string, string> = {
  MIT: `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`,
  'BSD-3-Clause': `Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`,
};

interface PackageJson {
  name: string;
  version: string;
  license?: string;
  author?: string | { name?: string };
  dependencies?: Record<string, string>;
}

const readPackage = (dir: string): PackageJson => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as PackageJson;

/** The package folder a bundled module came from, or undefined for the game's own code and virtual modules. */
export function packageDir(moduleId: string): string | undefined {
  const found = /^(.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+)[\\/]/.exec(moduleId.replace(/^\0/, ''));
  return found && existsSync(join(found[1], 'package.json')) ? found[1] : undefined;
}

/** Every package the client depends on, directly or not (the game's own `@wst` packages are followed, not listed). */
export function dependencyDirs(): string[] {
  const seen = new Set<string>();
  const dirs: string[] = [];
  const walk = (name: string) => {
    if (seen.has(name)) return;
    seen.add(name);
    const dir = join(MODULES, name);
    if (!existsSync(join(dir, 'package.json'))) return;
    if (!name.startsWith('@wst/')) dirs.push(dir);
    Object.keys(readPackage(dir).dependencies ?? {}).forEach(walk);
  };
  walk('@wst/client');
  return dirs;
}

function licenceText(dir: string, pkg: PackageJson): string {
  const files = readdirSync(dir)
    .filter((f) => /^(licen[cs]e|copying|notice)(\W|$)/i.test(f))
    .sort();
  if (files.some((f) => !/^notice/i.test(f))) {
    // Vite's file goes on to list what its command-line tool bundles, none of which reaches the game.
    return files.map((f) => readFileSync(join(dir, f), 'utf8').split('# Licenses of bundled dependencies')[0].trim()).join('\n\n');
  }
  const standard = STANDARD[pkg.license ?? ''];
  if (!standard) throw new Error(`${pkg.name} has no licence file and no standard text for "${pkg.license}": add it in notices.ts`);
  const author = typeof pkg.author === 'string' ? pkg.author : pkg.author?.name;
  return `(The package ships no licence file; this is the standard ${pkg.license} text.)\n\nCopyright (c) ${author ?? `the authors of ${pkg.name}`}\n\n${standard}`;
}

/** The notices for these package folders. Vite and its bundler are always in: both add a little code to the build. */
export function notices(dirs: Iterable<string>): string {
  const entries = new Map<string, string>();
  for (const dir of [...dirs, join(MODULES, 'vite'), join(MODULES, 'rolldown')]) {
    const pkg = readPackage(dir);
    if (pkg.name.startsWith('@wst/')) continue;
    const key = `${pkg.name} ${pkg.version}`;
    if (!entries.has(key)) entries.set(key, `${key}\nLicence: ${pkg.license ?? 'see below'}\n\n${licenceText(dir, pkg)}`);
  }
  const rule = `\n\n${'-'.repeat(78)}\n\n`;
  const body = [...entries.keys()].sort().map((key) => entries.get(key)!);
  return `Third-party notices for Digital Chaos\n\nThe game includes the open-source software below, each under its own licence.${rule}${body.join(rule)}\n`;
}

export function thirdPartyNotices(): Plugin {
  return {
    name: 'wst-third-party-notices',
    configureServer(server) {
      server.middlewares.use(`/${NOTICES_FILE}`, (_req, res) => {
        res.setHeader('content-type', 'text/plain; charset=utf-8');
        res.end(notices(dependencyDirs()));
      });
    },
    generateBundle(_options, bundle) {
      const dirs = new Set<string>();
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue;
        for (const id of chunk.moduleIds) {
          const dir = packageDir(id);
          if (dir) dirs.add(dir);
        }
      }
      this.emitFile({ type: 'asset', fileName: NOTICES_FILE, source: notices(dirs) });
    },
  };
}
