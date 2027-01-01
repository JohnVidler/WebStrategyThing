#!/usr/bin/env node
// Prints one of the client's development pages to a PNG in headless Chrome. Starts its own vite and Chrome on free ports
// with temporary directories, and stops only those.
//   node scripts/page-shot.mjs <page and query> <file.png> [width] [height]
//   node scripts/page-shot.mjs blueprint.html design-docs/graphics/mothership-blueprint.png 4200 2960
// A file called .webp is printed as WebP (Chrome only).
// BROWSER=firefox uses the installed Firefox instead, hidden and on a throwaway profile.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as net } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FIREFOX = process.env.FIREFOX ?? '/Applications/Firefox.app/Contents/MacOS/firefox';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), client = join(root, 'packages/client');
const [url, file, w = '1920', h = '1080'] = process.argv.slice(2);
const webp = file?.endsWith('.webp');
if (webp && process.env.BROWSER === 'firefox') throw new Error('Firefox prints PNG only');
if (!url || !file) throw new Error('usage: page-shot.mjs <page> <file.png> [width] [height]');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const temp = mkdtempSync(join(tmpdir(), 'wst-page-'));
let vite, browser, code = 0;

/** A browser's debugging socket: `ask` sends a command and waits for its answer; `heard` gets everything else. */
async function talk(url, heard) {
  const ws = new WebSocket(url), waiting = new Map();
  await new Promise((r, no) => { ws.onopen = r; ws.onerror = () => no(new Error('no answer from the browser')); });
  let id = 0;
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id === undefined) return heard(m);
    waiting.get(m.id)?.(m);
    waiting.delete(m.id);
  };
  return (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
}

async function openChrome() {
  browser = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${join(temp, 'chrome')}`, '--no-first-run', '--hide-scrollbars', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist',
    '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-default-apps', '--disable-extensions', '--no-default-browser-check', '--use-mock-keychain', 'about:blank'], { stdio: 'ignore' });
  let debug, page;
  for (let i = 0; i < 100 && !debug; i++) { await sleep(100); try { debug = Number(readFileSync(join(temp, 'chrome', 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch { /* not written yet */ } }
  for (let i = 0; i < 50 && !page; i++) { page = (await (await fetch(`http://127.0.0.1:${debug}/json/list`)).json()).find((t) => t.type === 'page'); if (!page) await sleep(100); }
  const ask = await talk(page.webSocketDebuggerUrl, (m) => {
    if (m.method === 'Runtime.exceptionThrown') console.error(m.params.exceptionDetails.exception?.description);
    if (m.method === 'Runtime.consoleAPICalled') console.log(...m.params.args.map((a) => a.value ?? a.description));
  });
  await ask('Runtime.enable');
  await ask('Page.enable');
  await ask('Emulation.setDeviceMetricsOverride', { width: Number(w), height: Number(h), deviceScaleFactor: 1, mobile: false });
  return {
    go: (address) => ask('Page.navigate', { url: address }),
    js: async (expression) => (await ask('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.result?.value,
    picture: async () => (await ask('Page.captureScreenshot', webp ? { format: 'webp', quality: 84 } : {})).result.data,
  };
}

async function openFirefox() {
  const profile = join(temp, 'firefox');
  mkdirSync(profile);
  const prefs = { 'app.update.disabledForTesting': true, 'app.update.auto': false, 'app.update.enabled': false, 'app.update.background.enabled': false, 'app.update.service.enabled': false, 'browser.shell.checkDefaultBrowser': false, 'browser.startup.page': 0,
    'browser.aboutwelcome.enabled': false, 'datareporting.policy.dataSubmissionEnabled': false, 'toolkit.telemetry.enabled': false, 'extensions.update.enabled': false, 'app.normandy.enabled': false, 'browser.safebrowsing.update.enabled': false };
  writeFileSync(join(profile, 'user.js'), Object.entries(prefs).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});\n`).join(''));
  browser = spawn(FIREFOX, ['--headless', '--no-remote', '--profile', profile, '--remote-debugging-port=0'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const address = await new Promise((r, no) => {
    let said = '';
    browser.stderr.on('data', (d) => { const found = /WebDriver BiDi listening on (ws:\S+)/.exec((said += d)); if (found) r(found[1]); });
    setTimeout(() => no(new Error(`Firefox did not answer: ${said}`)), 30000).unref();
  });
  const raw = await talk(`${address}/session`, (m) => { if (m.method === 'log.entryAdded') console.log(m.params.text); });
  const ask = async (method, params) => { const got = await raw(method, params); if (got.type === 'error') throw new Error(`${method}: ${got.message}`); return got.result; };
  await ask('session.new', { capabilities: {} });
  await ask('session.subscribe', { events: ['log.entryAdded'] });
  const { context } = (await ask('browsingContext.getTree')).contexts[0];
  await ask('browsingContext.setViewport', { context, viewport: { width: Number(w), height: Number(h) }, devicePixelRatio: 1 });
  return {
    go: (url) => ask('browsingContext.navigate', { context, url, wait: 'none' }),
    // Values cross as JSON text, which saves unpacking the protocol's own form.
    js: async (expression) => { const text = (await ask('script.evaluate', { expression: `Promise.resolve(${expression}).then((v) => JSON.stringify(v ?? null))`, target: { context }, awaitPromise: true })).result?.value; return text === undefined ? undefined : JSON.parse(text); },
    picture: async () => (await ask('browsingContext.captureScreenshot', { context })).data,
  };
}

try {
  const port = await new Promise((r) => { const s = net().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  vite = await createServer({ root: client, configFile: join(client, 'vite.config.ts'), logLevel: 'error', cacheDir: join(temp, 'vite'), server: { port, strictPort: true, host: '127.0.0.1', hmr: false, watch: null } });
  await vite.listen();
  const { go, js, picture } = await (process.env.BROWSER === 'firefox' ? openFirefox() : openChrome());
  await go(`http://127.0.0.1:${port}/${url}`);
  // A page says when it is ready; one with several pictures to take lists them in __shots and draws each when asked.
  let state;
  for (let i = 0; i < 300 && !state; i++) { await sleep(200); state = await js('window.__error ?? (window.__ready ? "ready" : "")'); }
  if (state !== 'ready') throw new Error(state || 'timed out');
  const shots = (await js('window.__shots ?? null')) ?? [''];
  for (const shot of shots) {
    if (shot) await js(`window.__show(${JSON.stringify(shot)})`);
    const out = resolve(shot ? file.replace(/(\.\w+)$/, `-${shot}$1`) : file);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, Buffer.from(await picture(), 'base64'));
    console.log(out);
  }
} catch (err) {
  console.error(String(err));
  code = 1;
} finally {
  if (browser && browser.exitCode === null) { const gone = new Promise((r) => browser.once('exit', r)); browser.kill(); await gone; }
  await vite?.close();
  rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
process.exit(code);
