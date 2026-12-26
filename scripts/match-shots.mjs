// Screenshots of a real match: node scripts/match-shots.mjs OUT_DIR [SCENARIO.mjs] [--port-less options]
// Starts its own game server, vite and headless Chrome on free ports with temporary directories, and stops only those.
// BROWSER=firefox uses the installed Firefox instead (hidden, on a throwaway profile).
// The scenario module's default export is given the page (see `api` below); without one, a few views of a single-player
// match set up with the dev tools are taken: a base with walls and a construction site, a fight, night and far out.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FIREFOX = process.env.FIREFOX ?? '/Applications/Firefox.app/Contents/MacOS/firefox';
const [out, scenario] = process.argv.slice(2);
if (!out) {
  console.error('usage: node scripts/match-shots.mjs OUT_DIR [SCENARIO.mjs]');
  process.exit(2);
}
const root = resolve(import.meta.dirname, '..');
const client = join(root, 'packages/client');
const temp = mkdtempSync(join(tmpdir(), 'wst-match-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((r) => {
  const s = createNetServer();
  s.listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => r(port));
  });
});

const BROWSER = process.env.BROWSER ?? 'chrome';
let server, vite, browser, socket;
async function gone(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const done = new Promise((r) => child.once('exit', r));
  child.kill();
  await done;
}
async function stop() {
  socket?.close();
  await gone(browser);
  await vite?.close();
  await gone(server);
  rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop().finally(() => process.exit(1)));

/** Opens a socket that answers numbered requests; `heard` gets everything else. */
async function talk(url, heard) {
  socket = new WebSocket(url);
  await new Promise((r, no) => ((socket.onopen = r), (socket.onerror = no)));
  let id = 0;
  const waiting = new Map();
  socket.onmessage = (e) => {
    const m = JSON.parse(e.data);
    const done = waiting.get(m.id);
    waiting.delete(m.id);
    if (done) done(m);
    else heard(m);
  };
  return (method, params = {}) => new Promise((r) => {
    waiting.set(++id, r);
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function chromeOf(errors) {
  const profile = join(temp, 'chrome');
  browser = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars',
    // Keep the installed Chrome to itself: no updates, sync, extensions or keychain.
    '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-default-apps', '--disable-extensions', '--no-default-browser-check', '--use-mock-keychain', '--enable-unsafe-swiftshader', '--mute-audio', ...(process.env.CHROME_FLAGS?.split(' ') ?? []), 'about:blank'], { stdio: 'ignore' });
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
  const ask = await talk(page.webSocketDebuggerUrl, (m) => {
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) errors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
  });
  const send = async (method, params) => (await ask(method, params)).result;
  await send('Runtime.enable');
  await send('Page.enable');
  return {
    cdp: send,
    js: async (expression) => {
      const got = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (got.exceptionDetails) throw new Error(got.exceptionDetails.exception?.description ?? got.exceptionDetails.text);
      return got.result?.value;
    },
    size: (width, height, scale = 1) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false }),
    preload: (source) => send('Page.addScriptToEvaluateOnNewDocument', { source }),
    go: (url) => send('Page.navigate', { url }),
    picture: async () => (await send('Page.captureScreenshot')).data,
  };
}

/** The installed Firefox, hidden, on a profile of its own that is thrown away, and with its updater off. */
async function firefox(errors) {
  const profile = join(temp, 'firefox');
  mkdirSync(profile);
  const prefs = {
    'app.update.disabledForTesting': true, 'app.update.auto': false, 'app.update.enabled': false, 'app.update.background.enabled': false, 'app.update.service.enabled': false,
    'browser.shell.checkDefaultBrowser': false, 'browser.startup.page': 0, 'browser.aboutwelcome.enabled': false, 'datareporting.policy.dataSubmissionEnabled': false,
    'toolkit.telemetry.enabled': false, 'extensions.update.enabled': false, 'app.normandy.enabled': false, 'media.volume_scale': '0.0', 'browser.safebrowsing.update.enabled': false,
    ...(process.env.UNCAPPED ? { 'layout.frame_rate': 0 } : {}),
  };
  writeFileSync(join(profile, 'user.js'), Object.entries(prefs).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});\n`).join(''));
  browser = spawn(FIREFOX, ['--headless', '--no-remote', '--profile', profile, '--remote-debugging-port=0'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const url = await new Promise((r, no) => {
    let said = '';
    browser.stderr.on('data', (d) => {
      const found = /WebDriver BiDi listening on (ws:\S+)/.exec((said += d));
      if (found) r(found[1]);
    });
    browser.once('exit', () => no(new Error(`Firefox did not start: ${said}`)));
    setTimeout(() => no(new Error(`Firefox did not answer: ${said}`)), 30000).unref();
  });
  const ask = await talk(`${url}/session`, (m) => {
    if (m.method === 'log.entryAdded' && (m.params.level === 'error' || m.params.level === 'warn')) errors.push(m.params.text);
  });
  const send = async (method, params) => {
    const got = await ask(method, params);
    if (got.type === 'error') throw new Error(`${method}: ${got.error} ${got.message}`);
    return got.result;
  };
  await send('session.new', { capabilities: {} });
  await send('session.subscribe', { events: ['log.entryAdded'] });
  const context = (await send('browsingContext.getTree')).contexts[0].context;
  return {
    js: async (expression) => {
      const got = await send('script.evaluate', { expression: `(async () => JSON.stringify(await (0, eval)(${JSON.stringify(expression)})))()`, target: { context }, awaitPromise: true });
      if (got.type === 'exception') throw new Error(got.exceptionDetails.text);
      return got.result.value === undefined ? undefined : JSON.parse(got.result.value);
    },
    size: (width, height, scale = 1) => send('browsingContext.setViewport', { context, viewport: { width, height }, devicePixelRatio: scale }),
    preload: (source) => send('script.addPreloadScript', { functionDeclaration: `() => { ${source} }` }),
    go: (url) => send('browsingContext.navigate', { context, url, wait: 'none' }),
    picture: async () => (await send('browsingContext.captureScreenshot', { context })).data,
  };
}

let failed = false;
try {
  mkdirSync(out, { recursive: true });
  const serverPort = await freePort();
  server = spawn(process.execPath, ['--import', 'tsx', join(root, 'packages/server/src/index.ts')], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, PORT: String(serverPort), WST_DEV_TOOLS: '1', WST_HUB_URL: '' } });
  for (let i = 0; ; i++) {
    try {
      await fetch(`http://127.0.0.1:${serverPort}/api/v1/rooms`);
      break;
    } catch (err) {
      if (i > 100 || server.exitCode !== null) throw err;
      await sleep(100);
    }
  }
  process.env.WST_DEV_TOOLS = '1'; // the client's dev build, for `window.game.send`
  const { createServer } = await import('vite');
  // The console's own objects (`game`, `units`, `blueprints`), put where the script can reach them.
  const reach = { name: 'wst-reach', transform: (code, file) => (file.endsWith('/src/consoleEval.ts') ? `${code}\nglobalThis.__exposed = exposed;\n` : undefined) };
  // A scenario may add vite plugins of its own (`export const plugins`), to instrument the client.
  const scene = scenario ? await import(pathToFileURL(resolve(scenario)).href) : undefined;
  const port = await freePort();
  vite = await createServer({ root: client, configFile: join(client, 'vite.config.ts'), logLevel: 'error', cacheDir: join(temp, 'vite'), plugins: [reach, ...(scene?.plugins ?? [])], server: { port, strictPort: true, host: '127.0.0.1', hmr: false, watch: null, proxy: { '/api/v1': { target: `http://127.0.0.1:${serverPort}`, changeOrigin: true, ws: true } } } });
  // The file's own proxy is merged over; make sure ours is the one that stands.
  if (vite.config.server.proxy['/api/v1'].target !== `http://127.0.0.1:${serverPort}`) throw new Error('the proxy points elsewhere');
  await vite.listen();

  const errors = [];
  const { js, size, preload, go, picture, cdp } = BROWSER === 'firefox' ? await firefox(errors) : await chromeOf(errors);
  // The first document, about:blank, has no storage to write to.
  await preload(`try{localStorage.setItem('wst-flashing-warning-accepted','1');localStorage.setItem('wst-data-notice','99');localStorage.setItem('wst-player-name','Tester');localStorage.setItem('wst-name-set','1');}catch{}`);
  await size(1280, 800);

  const api = {
    out, js, sleep, size, errors, cdp, preload,
    /** A new single-player room on `mapId`, joined, with the game running. `query` is added to the address. */
    async match(mapId = 'crossroads', query = '') {
      const made = await (await fetch(`http://127.0.0.1:${serverPort}/api/v1/rooms`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'solo', mapId }) })).json();
      if (!made.room) throw new Error(`no room: ${JSON.stringify(made)}`);
      await go(`http://127.0.0.1:${port}/?room=${made.room}${query}`);
      for (let i = 0; i < 300; i++) {
        await sleep(100);
        if (await js(`(() => { const x = window.__exposed; if (!x?.get('game')?.value.internals) return false; for (const n of ['game', 'units', 'blueprints']) window[n] = x.get(n)?.value; return game.internals.state.myId > 0 && game.internals.state.terrain.width > 1; })()`)) return;
      }
      throw new Error('the match did not start');
    },
    dev: (cmd) => js(`game.send({t:'dev', cmd:${JSON.stringify(cmd)}})`),
    send: (msg) => js(`game.send(${JSON.stringify(msg)})`),
    /** Looks at tile (x, y) at `ppt` px a tile. */
    look: (x, y, ppt) => js(`(() => { const r = game.internals.renderer; r.takeCamera(); r.zoom = ${ppt} / r.fitScale(); r.camX = ${x}; r.camY = ${y}; r.laidOutFor = ''; })()`),
    async shot(name) {
      const file = join(out, `${name}.png`);
      writeFileSync(file, Buffer.from(await picture(), 'base64'));
      console.log(file);
      return file;
    },
  };

  const run = scene ? scene.default : demo;
  await run(api);
  for (const error of errors) console.error(error);
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  await stop();
}
process.exit(failed ? 1 : 0);

async function demo({ match, dev, send, js, look, shot, sleep }) {
  await match('great-plains');
  await sleep(1500);
  const me = await js('game.internals.state.myId');
  await dev({ kind: 'fog', on: false });
  await dev({ kind: 'weather', sun: 100, wind: 30, sky: 0, intensity: 0, change: 0 });
  await dev({ kind: 'give', owner: me, amount: 100000 });
  const spawnAt = (owner, template, x, y, count = 1) => dev({ kind: 'spawn', owner, template, x, y, count });
  const [X, Y] = await js('(() => { const t = game.internals.state.terrain; return [t.width >> 1, t.height >> 1]; })()');
  await dev({ kind: 'terrain', x: X, y: Y, r: 14, elevation: 0 });
  await dev({ kind: 'terrain', x: X + 11, y: Y - 8, r: 2, elevation: 4 });
  await dev({ kind: 'terrain', x: X + 11, y: Y + 7, r: 2, elevation: -4 });
  await dev({ kind: 'terrain', x: X - 12, y: Y + 8, r: 2, elevation: -7 });
  await dev({ kind: 'remove', x: X, y: Y, r: 40, owner: -1, scope: { units: true, buildings: true, resources: false } });
  await sleep(600);
  for (const [t, x, y] of [['HQ', -9, -4], ['Vehicle Factory', -4, -6], ['Solar Array', 1, -6], ['Wind Turbine', 4, -6], ['Charging Pad', 1, -1], ['Laser Turret', 5, -1], ['Radar Tower', -9, 2], ['Resource Silo', -5, 2], ['Power Pylon', -1, -3]]) await spawnAt(me, t, X + x, Y + y);
  for (const [i, t] of ['Scout', 'Tank', 'Harvester', 'Builder', 'Walker', 'Hawk', 'Rocket Truck', 'Colossus'].entries()) await spawnAt(me, t, X - 7 + i * 2, Y + 5);
  await dev({ kind: 'field', x: X + 7, y: Y + 3, amount: 5000 });
  await send({ t: 'defineBlueprint', name: 'Wall', parts: ['frame.small', 'armor.plate', 'armor.plate'] });
  await sleep(1000);
  const wall = await js(`blueprints.get('Wall')?.id ?? null`);
  const builder = await js(`units.mine().find((u) => u.name === 'Builder')?.id ?? null`);
  console.log('wall', wall, 'builder', builder);
  const at = [];
  for (let i = -10; i <= 0; i++) at.push([i, 8]);
  for (let j = 5; j < 8; j++) at.push([-10, j]);
  for (const [x, y] of at) await send({ t: 'place', blueprint: wall, x: X + x, y: Y + y, builders: [builder], queue: true });
  await sleep(600);
  await dev({ kind: 'finish', owner: me });
  await sleep(300);
  // Two sites left going up.
  for (const [name, x, y] of [['Heavy Factory', 8, -6], ['Energy Storage', 8, -2]]) {
    const bp = await js(`blueprints.get(${JSON.stringify(name)})?.id ?? null`);
    await send({ t: 'place', blueprint: bp, x: X + x, y: Y + y, builders: [builder], queue: true });
  }
  await sleep(2500);
  await look(X - 1, Y, 48);
  await sleep(1200);
  await shot('base-day');
  await look(X + 2, Y - 2, 96);
  await sleep(800);
  await shot('close');
  await look(X, Y, 22);
  await sleep(800);
  await shot('simple');
  await look(X, Y, 8);
  await sleep(1000);
  await shot('far');
  await dev({ kind: 'weather', sun: 0, wind: 30, sky: 0, intensity: 0, change: 0 });
  await dev({ kind: 'levelSettings', time: 90, cycle: false, lightMin: 0, lightMax: 0, unitCap: 256 });
  await look(X - 1, Y, 48);
  await sleep(2500);
  await shot('base-night');
  await dev({ kind: 'levelSettings', time: -1, cycle: true, lightMin: 100, lightMax: 100, unitCap: 256 });
  await dev({ kind: 'weather', sun: 100, wind: 30, sky: 0, intensity: 0, change: 0 });
  // A fight: two groups of mixed units a few tiles apart.
  for (const [i, t] of ['Tank', 'Walker', 'Scout', 'Rocket Truck', 'Hawk', 'Juggernaut'].entries()) await spawnAt(0, t, X - 4 + i * 2, Y + 14, 2);
  for (const [i, t] of ['Tank', 'Walker', 'Scout', 'Rocket Truck', 'Hawk', 'Juggernaut'].entries()) await spawnAt(me, t, X - 4 + i * 2, Y + 18, 2);
  await look(X, Y + 16, 48);
  await sleep(2500);
  await shot('fight');
  await sleep(2500);
  await shot('fight-later');
  await sleep(6000);
  await shot('fight-end');
}
