// Pages of this folder to PNG in headless Chrome (own profile and free ports; stops only what it starts).
//   node tools/briefing/shoot.mjs render <room> [spp] [w] [h]   traces a room to out/rooms/<room>.png
//   node tools/briefing/shoot.mjs keep <room>[.layer] [spp]       the same, as light for the client: src/briefing/pictures/<room>[-layer].webp
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '../..');
const [mode, what, a, b, c] = process.argv.slice(2);
const render = mode === 'render', [name, layer] = what.split('.');
const [w, h] = render ? [Number(b ?? 1920), Number(c ?? 1080)] : [Number(b ?? 1920), Number(c ?? 1080)];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.ttf': 'font/ttf' };
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const file = path.startsWith('/fonts/') ? join(root, 'packages/client/public', path) : join(root, path);
  if (!file.startsWith(root) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'text/plain' }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const profile = mkdtempSync(join(tmpdir(), 'wst-briefing-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist',
  '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-default-apps', '--disable-extensions', '--no-default-browser-check', '--use-mock-keychain', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let code = 0;
try {
  let port;
  for (let i = 0; i < 100 && !port; i++) { await sleep(100); try { port = Number(readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch { /* not written yet */ } }
  let page;
  for (let i = 0; i < 50 && !page; i++) { page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page'); if (!page) await sleep(100); }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const waiting = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown') console.error(m.params.exceptionDetails.exception?.description); waiting.get(m.id)?.(m.result); waiting.delete(m.id); };
  const send = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value;
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  const base = `http://127.0.0.1:${server.address().port}/tools/briefing`;
  const t0 = Date.now();
  await send('Page.navigate', { url: `${base}/trace.html?room=${name}&spp=${a ?? 64}&w=${w}&h=${h}${layer ? `&layer=${layer}` : ''}${render ? '' : '&keep'}` });
  let state;
  while (!state && Date.now() - t0 < 560_000) { await sleep(200); state = await js('window.__error ?? (window.__ready ? "ready" : "")'); }
  if (state !== 'ready') throw new Error(state || `timed out at sample ${await js('window.__at')}`);
  const out = render ? join(here, 'out/rooms', `${name}.png`) : join(root, 'packages/client/src/briefing/pictures', `${name}${layer ? `-${layer}` : ''}.webp`);
  mkdirSync(dirname(out), { recursive: true });
  const data = (await js(`document.querySelector('canvas').toDataURL('image/${render ? 'png' : 'webp'}', 0.94)`)).split(',')[1];
  writeFileSync(out, Buffer.from(data, 'base64'));
  console.log(out, `${((Date.now() - t0) / 1000).toFixed(1)}s`);
} catch (err) { console.error(String(err)); code = 1; } finally {
  const gone = new Promise((r) => chrome.once('exit', r)); chrome.kill(); await gone; server.close(); server.closeAllConnections();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
process.exit(code);
