import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import { createLevelMatch, DROP_LAND_TICKS, parseLevel as parseLevelDoc, serialiseLevel, Weather, type Climate } from '@wst/engine';
import { CAMPAIGNS_DIR, campaignLevel, campaignMap, loadCampaigns, readLevel, refreshCampaigns } from '../src/campaign';
import { Match } from '../src/match';

const rows = (w: number, h: number, cell = '0') => Array.from({ length: h }, () => cell.repeat(w));

/** A small hand-written v2 level: the player drops in the top-left, a computer opponent has a base in the other corner. */
const level = (extra: Record<string, unknown> = {}) => ({
  format: 'wst-level',
  version: 2,
  seed: 7,
  meta: { name: 'One', briefing: { title: 'Chapter One', story: ['Hello.'], objectives: ['Win'] } },
  terrain: { rows: rows(48, 48) },
  factions: [
    { slot: 1, name: 'You', kind: 'player', start: { type: 'drop', x: 6, y: 6 } },
    { slot: 2, name: 'Raiders', kind: 'bot', matter: 300, start: { type: 'base', x: 34, y: 33 }, bot: { skill: 2, pace: 1, home: { x: 38, y: 36 } } },
  ],
  objects: [{ type: 'field', x: 30, y: 28, amount: 3000 }],
  ...extra,
});

async function folder(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'wst-campaigns-'));
  const write = async (path: string, data: unknown) => {
    await mkdir(join(dir, path, '..'), { recursive: true });
    await writeFile(join(dir, path), typeof data === 'string' ? data : JSON.stringify(data));
  };
  await write('b-second/campaign.json', { name: 'Second', order: 2, maps: ['one'] });
  await write('b-second/maps/one.json', level());
  await write('a-first/campaign.json', { name: 'First', order: 1, summary: 'S', story: ['Intro'], maps: ['one', 'two', 'missing', 'old-format', 'broken', '../evil'] });
  await write('a-first/maps/one.json', level());
  await write('a-first/maps/two.json', level({ meta: { name: 'Two', briefing: { title: 'Chapter Two', story: ['Again.'] } } }));
  await write('a-first/maps/old-format.json', { name: 'Old', briefing: { title: 'Old', story: ['x'] }, map: { layout: 'open', width: 48, height: 48, seed: 1 }, triggers: [] });
  await write('a-first/maps/broken.json', '{ nope');
  await write('empty/campaign.json', { name: 'Empty', maps: [] });
  await write('not a valid id/campaign.json', { name: 'Skipped', maps: ['one'] });
  return dir;
}

class FakeSocket {
  readyState = 1;
  readonly sent: (string | Uint8Array)[] = [];
  send(data: string | Uint8Array): void {
    this.sent.push(data);
  }
  close(): void {
    this.readyState = 3;
  }
  get messages(): { t: string; [k: string]: unknown }[] {
    return this.sent.filter((d): d is string => typeof d === 'string').map((d) => JSON.parse(d));
  }
}
const asSocket = (s: FakeSocket) => s as unknown as WebSocket;
const ticks = (match: Match, n: number) => {
  for (let i = 0; i < n; i++) (match as unknown as { tick(): void }).tick();
};
const roomOf = (doc: unknown) => {
  const parsed = readLevel('c', 'one', doc as Record<string, unknown>)!;
  const match = new Match({ mode: 'campaign', level: parsed.level });
  const socket = new FakeSocket();
  match.join(asSocket(socket));
  ticks(match, 1); // the join is applied at the next tick
  return { match, socket, parsed };
};

describe('campaign loading', () => {
  it('lists campaigns by order, with levels in the manifest order, skipping unusable ones', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { info, levels } = await loadCampaigns(await folder());
    expect(info.map((c) => c.id)).toEqual(['a-first', 'b-second']);
    expect(info[0]).toMatchObject({ name: 'First', summary: 'S', story: ['Intro'] });
    expect(info[0].levels.map((l) => l.id)).toEqual(['one', 'two']);
    expect(info[0].levels[0].briefing).toMatchObject({ title: 'Chapter One', story: ['Hello.'], objectives: ['Win'], tips: [] });
    expect([...levels.keys()].sort()).toEqual(['a-first/one', 'a-first/two', 'b-second/one']);
    // A map in the older format is refused with a pointer to the migration.
    expect(warn.mock.calls.some((c) => String(c[0]).includes('old-format') && String(c[0]).includes('migrated'))).toBe(true);
  });

  it('gives the client the same level info as before and keeps the level document and triggers server-side', () => {
    const parsed = readLevel('c', 'one', level({ triggers: [{ id: 't1' }] }) as Record<string, unknown>)!;
    expect(Object.keys(parsed.info).sort()).toEqual(['briefing', 'description', 'height', 'id', 'layout', 'name', 'width']);
    expect(parsed.info).toMatchObject({ id: 'one', name: 'One', width: 48, height: 48 });
    expect(parsed.level.map).toMatchObject({ id: 'c/one', width: 48, height: 48 });
    expect(parsed.level.seed).toBe(7);
    expect(parsed.level.doc.factions).toHaveLength(2);
    expect(parsed.level.triggers).toEqual([{ id: 't1' }]);
    expect(JSON.stringify(parsed.info)).not.toContain('t1');
  });

  it('a missing folder means no campaigns', async () => {
    expect((await loadCampaigns(join(tmpdir(), 'wst-does-not-exist'))).info).toEqual([]);
  });

  it('the campaigns shipped in the repository all load', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    warn.mockClear();
    const { info } = await loadCampaigns();
    expect(info.map((c) => c.id)).toEqual(expect.arrayContaining(['tutorial', 'storyline']));
    for (const c of info) expect(c.levels.length).toBeGreaterThan(0);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('the level files in campaigns/', () => {
  it('every one is a level document with no errors or warnings, builds with no problems, and is written as the serialiser writes it', async () => {
    let count = 0;
    for (const campaign of (await readdir(CAMPAIGNS_DIR, { withFileTypes: true })).filter((e) => e.isDirectory())) {
      const manifest = JSON.parse(await readFile(resolve(CAMPAIGNS_DIR, campaign.name, 'campaign.json'), 'utf8')) as { maps: string[] };
      const files = (await readdir(resolve(CAMPAIGNS_DIR, campaign.name, 'maps'))).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
      expect(files.sort()).toEqual([...manifest.maps].sort());
      for (const id of files) {
        const where = `${campaign.name}/${id}`;
        const raw = await readFile(resolve(CAMPAIGNS_DIR, campaign.name, 'maps', `${id}.json`), 'utf8');
        const parsed = parseLevelDoc(JSON.parse(raw));
        expect({ where, errors: parsed.errors, warnings: parsed.warnings }).toEqual({ where, errors: [], warnings: [] });
        expect({ where, problems: createLevelMatch(parsed.doc!).problems }).toEqual({ where, problems: [] });
        expect(serialiseLevel(parsed.doc!)).toBe(raw.replace(/\r\n/g, '\n'));
        count++;
      }
    }
    expect(count).toBeGreaterThanOrEqual(6);
  });
});

describe('campaign match', () => {
  it('is a private one-human room on the level’s own map, with an opponent to beat', async () => {
    await refreshCampaigns();
    const lvl = campaignLevel('tutorial', '01-first-steps')!;
    const match = new Match({ mode: 'campaign', level: lvl });
    expect(match.capacity).toBe(1);
    expect(match.map).toMatchObject({ id: 'tutorial/01-first-steps', width: 48, height: 48 });
    const sent: string[] = [];
    const socket = { readyState: 1, send: (d: string) => sent.push(d), close: () => undefined } as unknown as WebSocket;
    match.join(socket);
    expect(match.inLobby).toBe(false);
    expect(match.roster()).toHaveLength(2);
  });

  it('builds the same world every time', async () => {
    await refreshCampaigns();
    const lvl = campaignLevel('storyline', '01-landfall')!;
    const a = new Match({ mode: 'campaign', level: lvl });
    const b = new Match({ mode: 'campaign', level: lvl });
    expect(a.sim.unit.dense.length).toBe(b.sim.unit.dense.length);
    expect(a.sim.unit.dense.length).toBeGreaterThan(0);
    expect(a.sim.terrain.encode()).toBe(b.sim.terrain.encode());
    expect(a.sim.terrain.encode()).toBe(lvl.doc.terrain.rows.join(''));
  });

  it('puts a moved field and a placed enemy turret exactly where the file says, with the right owners', () => {
    const doc = level({
      factions: [
        { slot: 1, name: 'You', kind: 'player', start: { type: 'drop', x: 6, y: 6 } },
        { slot: 2, name: 'Raiders', kind: 'bot', matter: 300, start: { type: 'base', x: 34, y: 33 }, bot: { skill: 2, pace: 1, home: { x: 38, y: 36 } } },
        { slot: 3, name: 'Garrison', kind: 'scripted', start: { type: 'none' } },
      ],
      objects: [
        { type: 'field', x: 20, y: 12, amount: 1234 },
        { type: 'unit', owner: 3, class: 'Laser Turret', x: 24, y: 12, hp: 100, energy: 100, name: 'Gate_Turret' },
        { type: 'unit', owner: 0, class: 'Wanderer', x: 10, y: 30, hp: 100, energy: 100 },
      ],
    });
    const { match, parsed } = roomOf(doc);
    const { sim } = match;
    // The field is where the file puts it, with its amount, and is the only one.
    expect(sim.resource.dense).toHaveLength(1);
    const field = sim.resource.dense[0];
    expect([sim.tileX(sim.pos.f.x[field]), sim.tileY(sim.pos.f.y[field])]).toEqual([20, 12]);
    expect(sim.resource.f.amount[field]).toBe(1234);
    // The turret is the third faction's (owner 3: the player is 1, the computer opponent 2), on its tile.
    const turret = sim.unit.dense.find((e) => sim.blueprintOf(e)?.name === 'Laser Turret')!;
    expect(sim.unit.f.owner[turret]).toBe(3);
    expect(sim.footprintOf(turret)).toMatchObject({ x: 24, y: 12 });
    // The computer opponent's base is placed, the neutral wanderer stays neutral, and nothing of the player's exists until the pod lands.
    const owners = (o: number) => sim.unit.dense.filter((e) => sim.unit.f.owner[e] === o).length;
    expect(owners(2)).toBeGreaterThan(5);
    expect(owners(0)).toBe(1);
    expect(owners(1)).toBe(0);
    expect(match.roster().map((r) => r.name).sort()).toEqual(['Garrison', 'Player 1', 'Raiders']);
    expect(parsed.level.doc.objects).toHaveLength(3);
  });

  it('drops the human where the file says, and the computer faction acts', () => {
    const { match, socket } = roomOf(level());
    const { sim } = match;
    const drop = socket.messages.find((m) => m.t === 'drop')!;
    expect(drop).toMatchObject({ x: 6, y: 6 });
    expect(sim.drops).toHaveLength(1);
    const mine = (o: number) => sim.unit.dense.filter((e) => sim.unit.f.owner[e] === o);
    ticks(match, DROP_LAND_TICKS + 5);
    const hq = mine(1).find((e) => sim.blueprintOf(e)?.name === 'HQ')!;
    expect(sim.footprintOf(hq)).toMatchObject({ x: 6, y: 6 });
    // Starter classes exist once for the human, even though the drop and the level both could define them.
    const names = sim.blueprints.ownedBy(1).filter((b) => !b.retired).map((b) => b.name);
    expect(new Set(names).size).toBe(names.length);
    // The opponent moves its units and builds within a couple of minutes of game time.
    const before = new Map(mine(2).map((e) => [e, `${sim.pos.f.x[e]},${sim.pos.f.y[e]}`]));
    const count = mine(2).length;
    ticks(match, 600);
    const moved = mine(2).some((e) => before.has(e) && before.get(e) !== `${sim.pos.f.x[e]},${sim.pos.f.y[e]}`);
    expect(moved || mine(2).length !== count).toBe(true);
    expect(sim.tick).toBeGreaterThan(600);
  });

  it('counts the opposition for victory: scripted factions count, neutral ones do not, and losing everything loses', () => {
    const doc = level({
      factions: [
        { slot: 1, name: 'You', kind: 'player', start: { type: 'drop', x: 6, y: 6 } },
        { slot: 2, name: 'Raiders', kind: 'bot', matter: 300, start: { type: 'base', x: 34, y: 33 } },
        { slot: 3, name: 'Garrison', kind: 'scripted', start: { type: 'none' } },
      ],
      objects: [
        { type: 'unit', owner: 3, class: 'Laser Turret', x: 24, y: 12, hp: 100, energy: 100 },
        { type: 'unit', owner: 0, class: 'Wanderer', x: 10, y: 30, hp: 100, energy: 100 },
      ],
    });
    const over = (socket: FakeSocket) => socket.messages.find((m) => m.t === 'matchOver');
    const destroy = (match: Match, owner: number) => {
      for (const e of [...match.sim.unit.dense]) if (match.sim.unit.f.owner[e] === owner) match.sim.destroyEntity(e);
    };
    const won = roomOf(doc);
    ticks(won.match, DROP_LAND_TICKS + 10);
    expect(over(won.socket)).toBeUndefined();
    destroy(won.match, 2);
    ticks(won.match, 10);
    expect(over(won.socket)).toBeUndefined(); // the garrison still stands
    destroy(won.match, 3);
    ticks(won.match, 10);
    expect(over(won.socket)).toMatchObject({ winner: 1, winners: [1] }); // the wanderer does not count

    const lost = roomOf(doc);
    ticks(lost.match, DROP_LAND_TICKS + 40); // the pod has landed and unloaded
    destroy(lost.match, 1);
    ticks(lost.match, 10);
    expect(over(lost.socket)?.winners).toEqual(expect.arrayContaining([2, 3]));
  });
});

describe('campaign levels as multiplayer maps', () => {
  it('names the map after its campaign and level, and only finds real levels', async () => {
    await refreshCampaigns();
    const found = campaignMap('tutorial/01-first-steps')!;
    expect(found.map).toMatchObject({ id: 'tutorial/01-first-steps', width: 48, height: 48 });
    expect(found.map.name).toMatch(/^.+\/.+$/);
    expect(campaignMap('tutorial/nope')).toBeUndefined();
    expect(campaignMap('crossroads')).toBeUndefined();
    expect(campaignMap('tutorial/01-first-steps/extra')).toBeUndefined();
  });

  it('runs as a free-for-all and as co-op, not as a private room, on the level’s terrain', async () => {
    await refreshCampaigns();
    const level = campaignMap('storyline/01-landfall')!;
    const versus = new Match({ mode: 'versus', level });
    expect(versus.map.id).toBe('storyline/01-landfall');
    expect(versus.capacity).toBe(4);
    expect(versus.inLobby).toBe(true);
    expect(versus.sim.terrain.encode()).toBe(campaignLevel('storyline', '01-landfall')!.doc.terrain.rows.join(''));
    expect(new Match({ mode: 'coop', level }).capacity).toBe(2);
  });
});

describe('drawn terrain', () => {
  it('uses the rows and the size of the file, and forces nothing open', () => {
    const grid = rows(30, 26);
    grid[5] = '0'.repeat(15) + '5' + '0'.repeat(14);
    grid[9] = '0'.repeat(8) + '4' + '0'.repeat(21);
    const parsed = readLevel('c', 'drawn', level({ terrain: { rows: grid }, factions: [{ slot: 1, kind: 'player', start: { type: 'drop', x: 3, y: 3 } }], objects: [] }))!;
    expect(parsed.info).toMatchObject({ width: 30, height: 26 });
    const match = new Match({ mode: 'campaign', level: parsed.level });
    expect(match.sim.terrain.heightAt(15, 5)).toBe(5);
    expect(match.sim.terrain.heightAt(8, 9)).toBe(4);
    expect(match.sim.terrain.encode()).toBe(grid.join(''));
  });

  it('skips a level whose terrain is ragged, too small or not terrain', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(readLevel('c', 'a', level({ terrain: { rows: [...rows(30, 29), '000'] } }))).toBeUndefined();
    expect(readLevel('c', 'b', level({ terrain: { rows: rows(10, 10) } }))).toBeUndefined();
    expect(readLevel('c', 'c', level({ terrain: { rows: rows(30, 30, 'x') } }))).toBeUndefined();
  });
});

describe('level climate', () => {
  it('reads the allowed weather and the wind and solar ranges, dropping what is bad', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const parsed = readLevel('c', 'sky', level({ climate: { skies: ['Rain', 'storm', 'fog'], windMin: 80, windMax: 20, solarMax: 250, solarMin: 'x' } }))!;
    expect(parsed.level.map.climate).toEqual({ skies: [1, 2], windMin: 20, windMax: 80, solarMax: 100 });
    expect(readLevel('c', 'pace', level({ climate: { spellSeconds: 60 } }))!.level.map.climate).toEqual({ spellTicks: 600 });
    expect(readLevel('c', 'none', level())!.level.map.climate).toBeUndefined();
  });

  it('holds the match to the climate', () => {
    const parsed = readLevel('c', 'calm', level({ climate: { skies: ['dry'], windMin: 10, windMax: 30, solarMin: 40, solarMax: 60 } }))!;
    const { sim } = new Match({ mode: 'campaign', level: parsed.level });
    for (let tick = 0; tick < 3000; tick += 7) {
      sim.tick = tick;
      expect(sim.windNow()).toBeGreaterThanOrEqual(10);
      expect(sim.windNow()).toBeLessThanOrEqual(30);
      expect(sim.solarNow()).toBeGreaterThanOrEqual(40);
      expect(sim.solarNow()).toBeLessThanOrEqual(60);
      expect(sim.weatherNow().kind).toBe(0);
    }
  });
});

describe('level settings', () => {
  const baseStart = { factions: [{ slot: 1, name: 'You', kind: 'player', start: { type: 'base', x: 6, y: 6 } }] };

  it('refuses the next unit once the level cap is reached, and says so', () => {
    const { match, socket } = roomOf(level({ ...baseStart, unitCap: 1 }));
    ticks(match, 5);
    const me = socket.messages.find((m) => m.t === 'welcome')!.playerId as number;
    const owned = match.sim.unit.dense.filter((e) => match.sim.unit.f.owner[e] === me && !match.sim.stats(e).structure && !match.sim.drone.has(e)).length;
    expect(owned).toBeGreaterThanOrEqual(1);
    expect(match.unitCap()).toBe(1);
    expect(socket.messages.find((m) => m.t === 'welcome')).toMatchObject({ unitCap: 1 });
    match.receive(asSocket(socket), { t: 'produce', building: 0, blueprint: 0 });
    ticks(match, 1);
    expect(socket.messages.filter((m) => m.t === 'error').some((m) => /Unit cap \(1\)/.test(String(m.message)))).toBe(true);
  });

  it('keeps the game limit when the level sets no cap, and never sends one', () => {
    const { match, socket } = roomOf(level(baseStart));
    expect(match.unitCap()).toBe(256);
    expect(socket.messages.find((m) => m.t === 'welcome')).not.toHaveProperty('unitCap');
  });

  it('sends the climate to the client and holds a fixed night dark on both sides', () => {
    const { match, socket } = roomOf(level({ climate: { dayStart: 100, dayFixed: true, lightMin: 5 } }));
    const welcome = socket.messages.find((m) => m.t === 'welcome')!;
    expect(welcome.climate).toMatchObject({ dayStart: 1000, dayFixed: true, lightMin: 5 });
    const client = new Weather();
    client.setClimate(welcome.climate as Climate);
    for (let tick = 0; tick < 2500; tick += 37) {
      match.sim.tick = tick;
      expect(match.sim.sunNow()).toBe(5);
      expect(client.light(tick)).toBe(5);
      expect(match.sim.solarNow()).toBe(0);
    }
  });

  it('opens with the starting sky', () => {
    const { match } = roomOf(level({ climate: { startSky: 'dust', skies: ['dry'] } }));
    match.sim.tick = 0;
    expect(match.sim.weatherNow().kind).toBe(4);
    match.sim.tick = 5000;
    expect(match.sim.weatherNow().kind).toBe(0);
  });
});
