import { resolve } from 'node:path';
import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';
import { thirdPartyNotices } from './notices.ts';

/** Short git hash of the game build: GIT_HASH (Docker builds have no .git) or `git rev-parse`. */
function gitHash(): string {
  if (process.env.GIT_HASH) return process.env.GIT_HASH.trim().slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'unknown';
  }
}

/** Git branch of the build: GIT_BRANCH (Docker builds have no .git) or the checked-out branch. */
function gitBranch(): string {
  if (process.env.GIT_BRANCH) return process.env.GIT_BRANCH.trim();
  try {
    return execSync('git rev-parse --abbrev-ref HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'unknown';
  }
}

/** Version tag of the build, or '' if it is not tagged: GIT_TAG (Docker builds have no .git) or the tag on HEAD. */
function gitTag(): string {
  if (process.env.GIT_TAG) return process.env.GIT_TAG.trim();
  try {
    return execSync('git describe --tags --exact-match --match "v*" HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return '';
  }
}

export default defineConfig({
  plugins: [thirdPartyNotices()],
  // WST_DEV_TOOLS=1 at build time keeps the dev panels in the client (npm run dev sets it); any other build drops them.
  define: { __GIT_HASH__: JSON.stringify(gitHash()), __GIT_BRANCH__: JSON.stringify(gitBranch()), __GIT_TAG__: JSON.stringify(gitTag()), __WST_DEV_TOOLS__: JSON.stringify(process.env.WST_DEV_TOOLS === '1') },
  server: {
    port: 5173,
    // Vite's default binds whatever `localhost` resolves to first, which on macOS is often IPv6 only ([::1]), so
    // http://127.0.0.1:5173 and v4-only resolvers fail. `true` listens on every address, v4 and v6.
    host: true,
    proxy: {
      '/api/v1': { target: 'http://127.0.0.1:8080', changeOrigin: true, ws: true },
    },
  },
  build: {
    target: 'es2024',
    // Two pages: the game and the script API docs (opened in a new tab or as an overlay).
    rolldownOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        docs: resolve(import.meta.dirname, 'docs.html'),
      },
    },
  },
});
