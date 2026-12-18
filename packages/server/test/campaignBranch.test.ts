import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { loadCampaigns, refreshCampaigns } from '../src/campaign';
import { keepTestLevel, testLevel } from '../src/devTestLevels';
import { successorOf } from '../src/levelMatch';
import { Match } from '../src/match';

/*
 * A small fixture campaign (not the shipped tutorial) whose first level branches with next(...): the script picks
 * "rescue" when the objective failed and "assault" otherwise, and the server reports the successor with the win.
 */

const rows = Array.from({ length: 40 }, () => '0'.repeat(40));
const SCRIPT = [
  'on(Start, () => {',
  '  objective(O_KEEP, SHOWN);',
  '  next(L_ASSAULT);',
  '});',
  'on(Destroyed, { unit: U_PRISONER }, () => {',
  '  objective(O_KEEP, FAILED);',
  '  next(L_RESCUE);',
  '});',
  'on(Timer, () => {',
  '  win();',
  '});',
].join('\n');

const level = (name: string, script?: string) => ({
  format: 'wst-level',
  version: 2,
  seed: 3,
  meta: { name, briefing: { title: name, story: ['Go.'] } },
  terrain: { rows },
  factions: [
    { slot: 1, name: 'You', kind: 'player', start: { type: 'drop', x: 6, y: 6 } },
    { slot: 2, name: 'Raiders', kind: 'scripted', start: { type: 'none' } },
  ],
  objects: [{ type: 'unit', owner: 1, class: 'Scout', x: 20, y: 20, hp: 100, energy: 100, name: 'Prisoner' }],
  victory: { type: 'script' },
  ...(script && {
    triggers: {
      script,
      triggers: [{ name: 'begin' }, { name: 'lost' }, { name: 'finish', enabled: false }],
      objectives: [{ key: 'keep', text: 'Keep the prisoner alive', state: 'hidden' }],
    },
  }),
});

async function fixture(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'wst-branch-'));
  const write = async (path: string, data: unknown) => {
    await mkdir(join(dir, path, '..'), { recursive: true });
    await writeFile(join(dir, path), JSON.stringify(data));
  };
  await write('fork/campaign.json', { name: 'Fork', maps: ['start', 'assault', 'rescue'] });
  await write('fork/maps/start.json', level('Start', SCRIPT));
  await write('fork/maps/assault.json', level('Assault'));
  await write('fork/maps/rescue.json', level('Rescue'));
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

function play(levelOf: unknown) {
  const match = new Match({ mode: 'campaign', level: levelOf as never, devTools: true });
  const socket = new FakeSocket();
  match.join(socket as unknown as WebSocket);
  const tick = (n: number) => {
    for (let i = 0; i < n; i++) (match as unknown as { tick(): void }).tick();
  };
  tick(65);
  const dev = (cmd: Record<string, unknown>) => {
    match.receive(socket as unknown as WebSocket, { t: 'dev', cmd } as never);
    tick(1);
  };
  const over = () => socket.messages.filter((m) => m.t === 'matchOver').at(-1);
  return { match, tick, dev, over };
}

describe('campaign branching', () => {
  it('gives every level its campaign and the usable ids in order', async () => {
    const loaded = await loadCampaigns(await fixture());
    const start = loaded.levels.get('fork/start')!;
    expect(start.campaign).toEqual({ level: 'start', levels: ['start', 'assault', 'rescue'] });
    expect(loaded.levels.get('fork/rescue')!.campaign!.level).toBe('rescue');
  });

  it('compiles the branching script with no problems, and the default follows the script (assault) on a plain win', async () => {
    const loaded = await loadCampaigns(await fixture());
    const a = play(loaded.levels.get('fork/start')!);
    expect(a.match.levelRoom!.director.problems).toEqual([]);
    a.dev({ kind: 'missionFire', trigger: 'finish' });
    a.tick(5);
    expect(a.over()).toMatchObject({ winner: 1, next: 'assault' });
  });

  it('picks the other branch when the game state calls for it', async () => {
    const loaded = await loadCampaigns(await fixture());
    const b = play(loaded.levels.get('fork/start')!);
    const room = b.match.levelRoom!;
    const prisoner = room.build.named.get('Prisoner')!;
    b.match.sim.damage(prisoner, 1_000_000, 2);
    b.tick(3);
    expect(room.director.objectives[0].state).toBe('failed');
    b.dev({ kind: 'missionFire', trigger: 'finish' });
    b.tick(5);
    expect(b.over()).toMatchObject({ next: 'rescue' });
  });

  it('a level with no script follows the campaign order, and the last level ends the campaign', async () => {
    const loaded = await loadCampaigns(await fixture());
    const second = loaded.levels.get('fork/assault')!;
    const room = play(second).match.levelRoom!;
    expect(successorOf(room)).toBe('rescue');
    expect(successorOf(play(loaded.levels.get('fork/rescue')!).match.levelRoom!)).toBe('');
  });

  it('ignores a successor that is not a level of the campaign', async () => {
    const loaded = await loadCampaigns(await fixture());
    const room = play(loaded.levels.get('fork/start')!).match.levelRoom!;
    room.director.successor = 'nowhere';
    expect(successorOf(room)).toBe('assault');
    room.director.successor = 'start';
    expect(successorOf(room)).toBe('assault');
  });

  it('a play-test of an edited level knows its campaign siblings, so next(L_X) compiles in the test room', async () => {
    await refreshCampaigns(await fixture());
    const kept = keepTestLevel(JSON.stringify(level('Edited', SCRIPT)), Date.now(), { campaign: 'fork', level: 'start' });
    expect('id' in kept).toBe(true);
    const made = testLevel((kept as { id: string }).id)!;
    expect(made.campaign).toEqual({ level: 'start', levels: ['start', 'assault', 'rescue'] });
    const test = play(made);
    expect(test.match.levelRoom!.director.problems).toEqual([]);
    const alone = keepTestLevel(JSON.stringify(level('Alone', SCRIPT)), Date.now());
    const loose = testLevel((alone as { id: string }).id)!;
    expect(loose.campaign).toBeUndefined();
    expect(play(loose).match.levelRoom!.director.problems.some((p) => p.includes('L_ASSAULT'))).toBe(true);
  });
});
