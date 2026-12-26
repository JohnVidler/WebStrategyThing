import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { Store } from '../src/store';

it('opens a database from before player keys: matches stay, name totals do not', () => {
  const folder = mkdtempSync(join(tmpdir(), 'wst-hub-'));
  try {
    const path = join(folder, 'hub.db');
    const old = new DatabaseSync(path);
    old.exec(`
      CREATE TABLE matches (id TEXT PRIMARY KEY, instance TEXT NOT NULL, ended_at INTEGER NOT NULL, mode TEXT NOT NULL,
        scenario TEXT NOT NULL, map_id TEXT NOT NULL, level TEXT, duration INTEGER NOT NULL, reason TEXT NOT NULL, dev INTEGER NOT NULL);
      CREATE TABLE sides (match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
        name TEXT NOT NULL COLLATE NOCASE, human INTEGER NOT NULL, named INTEGER NOT NULL, won INTEGER NOT NULL, left_early INTEGER NOT NULL, score REAL NOT NULL,
        created_units INTEGER NOT NULL, created_buildings INTEGER NOT NULL, lost_units INTEGER NOT NULL, lost_buildings INTEGER NOT NULL,
        destroyed_units INTEGER NOT NULL, destroyed_buildings INTEGER NOT NULL);
      CREATE INDEX sides_name ON sides(name);
      INSERT INTO matches VALUES ('a', 'one', 1000, 'versus', 'standard', 'crossroads', NULL, 600, 'eliminated', 0);
      INSERT INTO sides VALUES ('a', 'Ada', 1, 1, 1, 0, 100, 5, 2, 1, 0, 3, 1);
    `);
    old.close();
    new Store(path).close();
    const store = new Store(path); // the second time there is nothing left to change
    try {
      const [match] = store.recent(10);
      expect(match.sides).toEqual([expect.objectContaining({ name: 'Ada', won: true, destroyedUnits: 3, destroyedBuildings: 1 })]);
      expect(store.leaderboard(10)).toEqual([]);
      expect(store.addMatch({ ...match, id: 'b', sides: [{ ...match.sides[0], credential: `key:${'a'.repeat(64)}` }] })).toBe(true);
      expect(store.leaderboard(10)).toEqual([expect.objectContaining({ name: 'Ada', matches: 1 })]);
    } finally {
      store.close();
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
