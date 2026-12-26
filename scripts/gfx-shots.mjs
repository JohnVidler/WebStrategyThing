// Screenshots of the graphics review page: node scripts/gfx-shots.mjs OUT_DIR "sheet=NAME&ppt=48&tilt=0.5" ...
// Starts its own vite and headless Chrome on free ports with temporary directories, and stops only those.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const [out, ...shots] = process.argv.slice(2);
if (!out || !shots.length) {
  console.error('usage: node scripts/gfx-shots.mjs OUT_DIR "sheet=NAME&ppt=48&tilt=0.5" ...');
  process.exit(2);
}
const client = resolve(import.meta.dirname, '../packages/client');
const temp = mkdtempSync(join(tmpdir(), 'wst-gfx-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((r) => {
  const s = createNetServer();
  s.listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => r(port));
  });
});

let vite, chrome, cdp;
async function stop() {
  cdp?.close();
  if (chrome && chrome.exitCode === null && chrome.signalCode === null) {
    const gone = new Promise((r) => chrome.once('exit', r));
    chrome.kill();
    await gone;
  }
  await vite?.close();
  rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop().finally(() => process.exit(1)));

let failed = false;
try {
  mkdirSync(out, { recursive: true });
  const port = await freePort();
  vite = await createServer({ root: client, configFile: join(client, 'vite.config.ts'), logLevel: 'error', cacheDir: join(temp, 'vite'), server: { port, strictPort: true, host: '127.0.0.1', hmr: false, watch: null } });
  await vite.listen();

  const profile = join(temp, 'chrome');
  chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars',
    // Keep the installed Chrome to itself: no updates, sync, extensions or keychain.
    '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-default-apps', '--disable-extensions', '--no-default-browser-check', '--use-mock-keychain', '--enable-unsafe-swiftshader', 'about:blank'], { stdio: 'ignore' });
  // Chrome writes the port it chose into its profile.
  let debug;
  for (let i = 0; i < 100 && !debug; i++) {
    await sleep(100);
    try {
      debug = Number(readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
    } catch {
      // Not written yet.
    }
  }
  if (!debug) throw new Error('Chrome did not start');
  let page;
  for (let i = 0; i < 50 && !page; i++) {
    page = (await (await fetch(`http://127.0.0.1:${debug}/json/list`)).json()).find((t) => t.type === 'page');
    if (!page) await sleep(100);
  }
  cdp = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let id = 0;
  const waiting = new Map();
  let errors = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) errors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
    waiting.get(m.id)?.(m.result);
    waiting.delete(m.id);
  };
  const send = (method, params = {}) => new Promise((r) => {
    waiting.set(++id, r);
    cdp.send(JSON.stringify({ id, method, params }));
  });
  const js = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result?.value;
  await send('Runtime.enable');
  await send('Page.enable');

  for (const shot of shots) {
    const query = new URLSearchParams(shot);
    const width = Number(query.get('w') ?? 960), height = Number(query.get('h') ?? 640);
    errors = [];
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: 'about:blank' });
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/review.html?${shot}` });
    let state;
    for (let i = 0; i < 200 && !state; i++) {
      await sleep(100);
      state = await js(`location.pathname === '/review.html' ? (window.__error ?? (window.__ready ? 'ready' : '')) : ''`);
    }
    const name = [...query].map(([k, v]) => (k === 'sheet' ? v : `${k}${v}`)).join('-').replace(/[^\w.-]/g, '_');
    if (state !== 'ready') {
      failed = true;
      console.error(`${shot}: ${state || 'timed out'}`);
    } else {
      const file = join(out, `${name}.png`);
      writeFileSync(file, Buffer.from((await send('Page.captureScreenshot')).data, 'base64'));
      console.log(file);
    }
    for (const error of errors) console.error(`${shot}: ${error}`);
  }
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  await stop();
}
process.exit(failed ? 1 : 0);
