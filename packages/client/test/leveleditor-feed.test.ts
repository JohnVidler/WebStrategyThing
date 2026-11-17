import { describe, expect, it } from 'vitest';
import { LEVEL_FORMAT, LEVEL_VERSION, parseLevel, Unit, type LevelDoc } from '@wst/engine';
import { newLevel } from '../src/leveleditor/doc';
import { feedLevel } from '../src/leveleditor/feed';
import { ClientState } from '../src/state';

/** A level with a lake, a rock band, fields, buildings and units, `n` of each kind of object. */
function busyLevel(size: number, n: number): LevelDoc {
  const doc = newLevel(size, size, 'Busy');
  const rows: string[] = [];
  for (let y = 0; y < size; y++) {
    let row = '';
    for (let x = 0; x < size; x++) row += y > 20 && y < 40 && x > 30 && x < 70 ? 'c' : y === Math.floor(size / 2) && x % 9 !== 0 ? '4' : '0';
    rows.push(row);
  }
  const objects: LevelDoc['objects'] = [];
  for (let i = 0; i < n; i++) {
    const x = 12 + ((i * 7) % (size - 24));
    const y = 12 + ((i * 13) % (size / 2 - 14));
    if (i % 3 === 0) objects.push({ type: 'field', x, y, amount: 800 });
    else if (i % 3 === 1) objects.push({ type: 'unit', owner: 2, class: 'Laser Turret', x: x - (x % 3), y: y - (y % 3), hp: 100, energy: 100 });
    else objects.push({ type: 'unit', owner: 2, class: 'Guard', x, y, hp: 100, energy: 100 });
  }
  const factions = [...doc.factions, { slot: 2, name: 'Raiders', colour: 0xff6b5b, kind: 'scripted' as const, team: 0, matter: 0, start: { type: 'none' as const } }];
  return { ...doc, terrain: { ...doc.terrain, rows }, factions, objects, classes: [{ name: 'Guard', parts: ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light'], program: '', owners: [2], playerMay: false, required: false, lock: 'none' }] };
}

describe('level editor feed (Spike B)', () => {
  it('puts a built level into a spectator client state: terrain, classes, entities', () => {
    const doc = busyLevel(48, 30);
    const state = new ClientState();
    const fed = feedLevel(doc, state);
    expect(fed.info.full).toBe(true);
    expect(state.spectating).toBe(true);
    expect(state.fog).toBe(false);
    expect(state.vision.length).toBe(0);
    expect(state.terrain.width).toBe(48);
    expect(state.terrain.encode()).toBe(doc.terrain.rows.join(''));
    const placed = doc.objects.length - fed.build.problems.length;
    expect(state.world.store(Unit).dense.length).toBe(fed.build.sim.unit.dense.length);
    expect(state.world.store(Unit).dense.length).toBeGreaterThan(10);
    expect(placed).toBeGreaterThan(0);
    // Every placed unit's class reached the client's registry.
    for (const e of state.world.store(Unit).dense) expect(state.blueprints.get(state.world.store(Unit).f.blueprint[e])).toBeDefined();
    // The player's faction is the view's owner; the tick never moves.
    expect(state.myId).toBe(1);
    expect(state.tick).toBe(0);
  });

  it('a second feed replaces the first completely and gives the terrain a new shape key', () => {
    const state = new ClientState();
    feedLevel(busyLevel(48, 30), state);
    const first = state.terrain.shape;
    const small = newLevel(24, 24);
    feedLevel(small, state);
    expect(state.terrain.shape).toBeGreaterThan(first);
    expect(state.terrain.width).toBe(24);
    expect(state.world.store(Unit).dense.length).toBe(0);
  });

  it('shows the starter base of a base start', () => {
    const doc = newLevel(48, 48);
    const withBase: LevelDoc = { ...doc, factions: doc.factions.map((f) => (f.kind === 'player' ? { ...f, start: { type: 'base' as const, x: 14, y: 14 } } : f)) };
    const state = new ClientState();
    const fed = feedLevel(withBase, state);
    expect(fed.problems).toEqual([]);
    expect(state.world.store(Unit).dense.length).toBeGreaterThan(3);
  });

  it('a full rebuild of a 192x192 level with 300 objects is fast enough to do after every edit', () => {
    const doc = busyLevel(192, 300);
    expect(parseLevel(JSON.parse(JSON.stringify({ ...doc, format: LEVEL_FORMAT, version: LEVEL_VERSION }))).errors).toEqual([]);
    const state = new ClientState();
    feedLevel(doc, state); // warm up (module load, JIT)
    const times: number[] = [];
    let bytes = 0;
    for (let i = 0; i < 7; i++) {
      state.world.flush();
      const t0 = performance.now();
      bytes = feedLevel(doc, state).bytes;
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const placed = state.world.store(Unit).dense.length + doc.objects.filter((o) => o.type === 'field').length;
    expect(placed).toBeGreaterThan(200);
    console.log(`Spike B: full rebuild (createLevelMatch + encode + apply), 192x192, 300 objects (${placed} placed): median ${times[3].toFixed(1)} ms, worst ${times[6].toFixed(1)} ms, snapshot ${bytes} bytes`);
    expect(times[3]).toBeLessThan(250);
  });
});
