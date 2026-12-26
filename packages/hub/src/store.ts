import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { MatchReport, PlayerTotals, SideResult } from './protocol';

/** The game's placeholder names (`anon12345`, `Player 2`) are not anybody in particular. */
const PLACEHOLDER = /^(anon\d{5}|player \d+)$/i;

const TOTALS = `
  SELECT s.name AS name, COUNT(*) AS matches, SUM(s.won) AS wins, SUM(m.duration) AS seconds,
         SUM(s.destroyed_units) AS destroyedUnits, SUM(s.destroyed_buildings) AS destroyedBuildings,
         SUM(s.lost_units) AS lostUnits, SUM(s.lost_buildings) AS lostBuildings, MAX(m.ended_at) AS lastPlayed
  FROM sides s JOIN matches m ON m.id = s.match_id
  WHERE s.human = 1 AND s.named = 1 AND (m.dev = 0 OR :dev = 1)`;

/** Match history in one SQLite file (`:memory:` for tests). */
export class Store {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY, instance TEXT NOT NULL, ended_at INTEGER NOT NULL, mode TEXT NOT NULL,
        scenario TEXT NOT NULL, map_id TEXT NOT NULL, level TEXT, duration INTEGER NOT NULL,
        reason TEXT NOT NULL, dev INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sides (
        match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
        name TEXT NOT NULL COLLATE NOCASE, human INTEGER NOT NULL, named INTEGER NOT NULL,
        won INTEGER NOT NULL, left_early INTEGER NOT NULL, score REAL NOT NULL,
        created_units INTEGER NOT NULL, created_buildings INTEGER NOT NULL,
        lost_units INTEGER NOT NULL, lost_buildings INTEGER NOT NULL,
        destroyed_units INTEGER NOT NULL, destroyed_buildings INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS sides_name ON sides(name);
      CREATE INDEX IF NOT EXISTS matches_ended ON matches(ended_at);
    `);
  }

  /** Stores a match; false when one with this id is already there (a retried report). */
  addMatch(match: MatchReport): boolean {
    const insertMatch = this.db.prepare('INSERT OR IGNORE INTO matches VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const insertSide = this.db.prepare('INSERT INTO sides VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    this.db.exec('BEGIN');
    try {
      const { changes } = insertMatch.run(match.id, match.instance, match.endedAt, match.mode, match.scenario, match.mapId, match.level ?? null, match.duration, match.reason, Number(match.dev));
      if (changes) {
        for (const s of match.sides) {
          insertSide.run(match.id, s.name, Number(s.human), Number(!PLACEHOLDER.test(s.name)), Number(s.won), Number(s.left), s.score, s.createdUnits, s.createdBuildings, s.lostUnits, s.lostBuildings, s.destroyedUnits, s.destroyedBuildings);
        }
      }
      this.db.exec('COMMIT');
      return changes > 0;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /** Players by wins, then by fewest matches needed to get them. */
  leaderboard(limit: number, dev = false): PlayerTotals[] {
    const rows = this.db.prepare(`${TOTALS} GROUP BY s.name ORDER BY wins DESC, matches ASC, s.name ASC LIMIT :limit`).all({ dev: Number(dev), limit });
    return rows as unknown as PlayerTotals[];
  }

  player(name: string, dev = false): PlayerTotals | undefined {
    const row = this.db.prepare(`${TOTALS} AND s.name = :name GROUP BY s.name`).get({ dev: Number(dev), name });
    return row as unknown as PlayerTotals | undefined;
  }

  /** The latest matches, newest first. */
  recent(limit: number, dev = false): MatchReport[] {
    const matches = this.db.prepare('SELECT * FROM matches WHERE dev = 0 OR ? = 1 ORDER BY ended_at DESC LIMIT ?').all(Number(dev), limit);
    const sides = this.db.prepare('SELECT * FROM sides WHERE match_id = ? ORDER BY rowid');
    return matches.map((m) => ({
      id: m.id as string,
      instance: m.instance as string,
      endedAt: m.ended_at as number,
      mode: m.mode as string,
      scenario: m.scenario as string,
      mapId: m.map_id as string,
      ...(m.level !== null && { level: m.level as string }),
      duration: m.duration as number,
      reason: m.reason as string,
      dev: m.dev === 1,
      sides: sides.all(m.id as string).map(
        (s): SideResult => ({
          name: s.name as string,
          human: s.human === 1,
          won: s.won === 1,
          left: s.left_early === 1,
          score: s.score as number,
          createdUnits: s.created_units as number,
          createdBuildings: s.created_buildings as number,
          lostUnits: s.lost_units as number,
          lostBuildings: s.lost_buildings as number,
          destroyedUnits: s.destroyed_units as number,
          destroyedBuildings: s.destroyed_buildings as number,
        }),
      ),
    }));
  }

  close(): void {
    this.db.close();
  }
}
