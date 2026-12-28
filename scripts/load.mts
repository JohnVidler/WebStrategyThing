// Load test: N heavy two-player matches on one server, raising N until ticks run late. It drives a real server over its
// HTTP API and WebSockets, so the same run compares matches in one thread with matches in workers.
//
//   npm run load                                 starts its own server (on a free port) and raises the number of matches
//   npm run load -- --ramp=4,8,12 --seconds=30   chosen numbers of matches, longer windows
//   npm run load -- --url=http://localhost:8080  a server already running, started with WST_DEV_TOOLS=1 WST_MAX_ROOMS=1000 WST_BUSY_LOAD=0
//
// Other options: --units=N and --towers=N per side (default 200 and 40, as in perf-combat), --all (go on past the first
// late step), --server-log (print every line the server prints). The server it starts inherits this environment.
//
// Each match is a fogged free-for-all with two clients, two armies and two tower lines facing each other across the middle
// of the default map. The fight is kept going: everyone is healed once a second and every 25 s both armies are cleared away
// and marched in afresh. A client counts a tick as late when its frame arrives more
// than 125 ms after the one before (the step is 100 ms). A step is over the limit when more than 5% are, when the server's
// stats line says more than 5% of ticks started late (over 25 ms after they were due), or when clients get under 9.8
// ticks a second.

import { spawn, type ChildProcess } from 'node:child_process';
import { cpus, loadavg } from 'node:os';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { applyTick, GAME_COMPONENTS, SimEvent, TaskType, Unit, World } from '../packages/engine/src/index';

const arg = (name: string): string | undefined => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const flag = (name: string): boolean => process.argv.includes(`--${name}`);
const UNITS = Number(arg('units') ?? 200);
const TOWERS = Number(arg('towers') ?? 40);
const SECONDS = Number(arg('seconds') ?? 20);
const RAMP = (arg('ramp') ?? '1,2,4,6,8,10,12,16,20,24,28,32,40,48').split(',').map(Number);
const LATE_GAP_MS = 125;
/** How often both armies are replaced. */
const WAVE_MS = 25_000;
/** The server takes at most this many in one spawn command. */
const SPAWN_MAX = 50;

const ARMY = ['Scout', 'Hawk', 'Tank', 'Flamer', 'Lancer', 'Stormer', 'Rocket Truck', 'Rocket Artillery', 'Mortar Truck', 'Howitzer', 'Dart', 'Flak Truck', 'Guardian', 'Longbow', 'Disruptor', 'Aegis', 'Hive', 'Walker'];
const TOWER_CLASSES = ['Laser Turret', 'Mortar Tower', 'Flak Turret', 'Point Defence Tower', 'Rail Tower', 'Ion Tower', 'Smoke Tower', 'Shield Tower', 'Spotlight Tower', 'Radar Tower'];

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** The server's stats lines since the current window began. */
let serverStats: string[] = [];

async function startServer(): Promise<{ url: string; child: ChildProcess }> {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const env: NodeJS.ProcessEnv = { ...process.env, PORT: '0', WST_DEV_TOOLS: '1', WST_MAX_ROOMS: '1000', WST_BUSY_LOAD: '0', STATS_INTERVAL_MS: '5000' };
  // A load test reports to nobody.
  delete env.WST_HUB_URL;
  delete env.WST_HUB_TOKEN;
  const child = spawn(process.execPath, ['--import', 'tsx', 'packages/server/src/index.ts'], { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] });
  process.on('exit', () => child.kill());
  const url = await new Promise<string>((resolve, reject) => {
    let rest = '';
    child.stdout!.on('data', (chunk: Buffer) => {
      const lines = (rest + chunk.toString()).split('\n');
      rest = lines.pop()!;
      for (const line of lines) {
        const at = /listening on ws:\/\/localhost:(\d+)/.exec(line);
        if (at) resolve(`http://localhost:${at[1]}`);
        if (line.startsWith('stats: ') && !line.startsWith('stats:   ')) serverStats.push(line);
        if (flag('server-log')) console.log(`  server| ${line}`);
      }
    });
    child.on('exit', (code) => reject(new Error(`server exited (${code})`)));
  });
  return { url, child };
}

class Client {
  readonly world = new World(GAME_COMPONENTS);
  playerId = 0;
  width = 0;
  height = 0;
  /** Arrival times of tick frames while a window is being measured. */
  times: number[] | null = null;
  bytes = 0;
  closed = '';
  /** Shots and deaths this player has been shown, to check that there is still a fight going on. */
  shots = 0;
  deaths = 0;
  private readonly socket: WebSocket;
  readonly ready: Promise<void>;

  constructor(url: string, room: string, address: string) {
    this.socket = new WebSocket(`${url.replace(/^http/, 'ws')}/api/v1/ws?room=${room}`, { headers: { 'x-real-ip': address } });
    this.ready = new Promise((resolve, reject) => {
      this.socket.on('error', reject);
      this.socket.on('message', (data: Buffer, isBinary: boolean) => {
        if (isBinary) {
          if (this.times) {
            this.times.push(performance.now());
            this.bytes += data.byteLength;
          }
          const { events } = applyTick(this.world, data);
          for (let i = 0; i < events.length; i += 3) {
            if (events[i] === SimEvent.Shot) this.shots++;
            else if (events[i] === SimEvent.Death) this.deaths++;
          }
          return;
        }
        const msg = JSON.parse(data.toString()) as { t: string; playerId: number; width: number; height: number; message?: string };
        if (msg.t === 'welcome') {
          this.playerId = msg.playerId;
          this.width = msg.width;
          this.height = msg.height;
          resolve();
        }
        if (msg.t === 'error') console.error(`server: ${msg.message}`);
      });
      this.socket.on('close', (code, reason) => {
        this.closed = `${code} ${reason.toString()}`;
        reject(new Error(this.closed));
      });
    });
  }

  /** The ids of everything this player owns, from the frames so far. */
  get units(): number[] {
    const unit = this.world.store(Unit);
    return unit.dense.filter((e) => unit.f.owner[e] === this.playerId);
  }

  send(msg: object): void {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(msg));
  }

  dev(cmd: object): void {
    this.send({ t: 'dev', cmd });
  }

  close(): void {
    this.socket.removeAllListeners('close');
    this.socket.close();
  }
}

interface LoadRoom {
  clients: Client[];
  timers: NodeJS.Timeout[];
}

let opened = 0;

async function openRoom(url: string): Promise<LoadRoom> {
  const n = ++opened;
  // A different (private) address per room and player, so the per-address limits do not apply.
  const address = (who: number) => `10.${(n >> 8) & 255}.${n & 255}.${who}`;
  const response = await fetch(`${url}/api/v1/rooms`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': address(1) }, body: JSON.stringify({ mode: 'versus' }) });
  if (!response.ok) throw new Error(`could not open room ${n}: ${response.status} ${await response.text()}`);
  const { room } = (await response.json()) as { room: string };
  const clients = [new Client(url, room, address(1))];
  await clients[0].ready;
  clients.push(new Client(url, room, address(2)));
  await clients[1].ready;
  clients[0].send({ t: 'startGame' });
  await sleep(500);
  const cx = Math.floor(clients[0].width / 2);
  const cy = Math.floor(clients[0].height / 2);
  /** Spawns `total` units of the army's mix for one side. */
  const muster = (c: Client, side: number, total: number) => {
    const dir = side === 0 ? -1 : 1;
    ARMY.forEach((template, i) => {
      const count = Math.floor(total / ARMY.length) + (i < total % ARMY.length ? 1 : 0);
      if (count > 0) c.dev({ kind: 'spawn', owner: c.playerId, template, x: cx + dir * (5 + (i % 3) * 4), y: cy - 12 + Math.floor(i / 3) * 4, count: Math.min(SPAWN_MAX, count) });
    });
  };
  clients.forEach((c, side) => {
    const dir = side === 0 ? -1 : 1;
    for (let i = 0; i < TOWERS; i++) c.dev({ kind: 'spawn', owner: c.playerId, template: TOWER_CLASSES[i % TOWER_CLASSES.length], x: cx + dir * (14 + (i % 8) * 3), y: cy - 12 + Math.floor(i / 8) * 3, count: 1 });
    muster(c, side, UNITS);
  });
  const timers: NodeJS.Timeout[] = [];
  timers.push(setInterval(() => clients[0].dev({ kind: 'heal', owner: -1 }), 1000));
  // Orders are refused until the drop pods have landed.
  await sleep(7000);
  // Each side attacks through the other's lines.
  const attack = () => clients.forEach((c, side) => c.send({ t: 'command', units: c.units, task: TaskType.Attack, x: cx + (side === 0 ? 20 : -20), y: cy, target: -1, queue: false }));
  // A fight thins out as armies pass or pile up, so every so often both are cleared away and marched in afresh.
  const wave = async () => {
    clients.forEach((c) => c.dev({ kind: 'remove', x: cx, y: cy, r: 200, owner: c.playerId, scope: { units: true, buildings: false, resources: false } }));
    await sleep(300);
    clients.forEach((c, side) => {
      muster(c, side, UNITS);
      c.dev({ kind: 'give', owner: c.playerId, amount: 100_000 }); // rockets and flames are paid for in matter
    });
    await sleep(500);
    attack();
  };
  await wave();
  timers.push(setInterval(() => void wave(), WAVE_MS));
  return { clients, timers };
}

const at = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;

async function measure(rooms: LoadRoom[]) {
  const clients = rooms.flatMap((r) => r.clients);
  serverStats = [];
  for (const c of clients) {
    c.times = [];
    c.bytes = 0;
  }
  // Each match's first client is enough to count what happens in it.
  const tally = (key: 'shots' | 'deaths') => rooms.reduce((n, r) => n + r.clients[0][key], 0);
  const shotsBefore = tally('shots');
  const deathsBefore = tally('deaths');
  const began = performance.now();
  await sleep(SECONDS * 1000);
  const seconds = (performance.now() - began) / 1000;
  const gaps: number[] = [];
  let frames = 0;
  let bytes = 0;
  let slowest = Infinity;
  for (const c of clients) {
    const times = c.times!;
    c.times = null;
    frames += times.length;
    bytes += c.bytes;
    slowest = Math.min(slowest, times.length / seconds);
    for (let i = 1; i < times.length; i++) gaps.push(times[i] - times[i - 1]);
  }
  gaps.sort((a, b) => a - b);
  return {
    rate: frames / clients.length / seconds,
    slowest,
    p95: at(gaps, 0.95),
    worst: gaps[gaps.length - 1] ?? 0,
    late: gaps.length ? (gaps.filter((g) => g > LATE_GAP_MS).length * 100) / gaps.length : 100,
    kb: frames ? bytes / frames / 1024 : 0,
    units: clients.reduce((n, c) => n + c.units.length, 0) / rooms.length,
    shots: (tally('shots') - shotsBefore) / rooms.length / seconds,
    deaths: (tally('deaths') - deathsBefore) / rooms.length / seconds,
    closed: clients.filter((c) => c.closed).length,
  };
}

async function main(): Promise<void> {
  const own = arg('url') ? undefined : await startServer();
  const url = (arg('url') ?? own!.url).replace(/\/$/, '');
  console.log(`load: ${UNITS} units and ${TOWERS} towers a side, ${SECONDS} s windows, ${cpus().length} cores, load average ${loadavg()[0].toFixed(1)}, server ${url}`);
  const rooms: LoadRoom[] = [];
  let firstLate: number | undefined;
  let lastGood = 0;
  try {
    for (const n of RAMP) {
      while (rooms.length < n) rooms.push(await openRoom(url));
      await sleep(5000);
      const m = await measure(rooms);
      // The server's own count catches ticks that all start late by much the same, which leaves the gaps between them even.
      const stats = serverStats.at(-1);
      const serverLate = Number(/([\d.]+)% late/.exec(stats ?? '')?.[1] ?? 0);
      const over = m.late > 5 || serverLate > 5 || m.rate < 9.8 || m.closed > 0;
      console.log(
        `${String(n).padStart(3)} matches: ${m.rate.toFixed(2)} ticks/s (slowest client ${m.slowest.toFixed(2)}), gap p95 ${m.p95.toFixed(0)} ms, worst ${m.worst.toFixed(0)} ms, ${m.late.toFixed(1)}% late, ${m.kb.toFixed(1)} KB/frame, ${m.units.toFixed(0)} units and buildings a match (${m.shots.toFixed(0)} shots and ${m.deaths.toFixed(0)} deaths a second)${m.closed ? `, ${m.closed} clients dropped` : ''}${over ? '  <- late' : ''}`,
      );
      if (stats) console.log(`      server: ${stats.slice(stats.indexOf('messages | ') + 'messages | '.length)}`);
      if (over) firstLate ??= n;
      else if (firstLate === undefined) lastGood = n;
      if (over && !flag('all')) break;
    }
  } finally {
    for (const r of rooms) {
      r.timers.forEach(clearInterval);
      r.clients.forEach((c) => c.close());
    }
    own?.child.kill();
  }
  console.log(firstLate === undefined ? `No ticks ran late up to ${lastGood} matches.` : `Ticks run late at ${firstLate} matches (last good step: ${lastGood}). Load average now ${loadavg()[0].toFixed(1)}.`);
  process.exit(0);
}

void main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
