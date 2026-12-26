import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { GUEST, type MatchReport, type PlayerTotals, type SideResult } from './protocol';

const TOTALS = `
  SELECT p.id AS id, p.name AS name, COUNT(*) AS matches, SUM(s.won) AS wins, SUM(m.duration) AS seconds,
         SUM(s.destroyed_units) AS destroyedUnits, SUM(s.destroyed_buildings) AS destroyedBuildings,
         SUM(s.lost_units) AS lostUnits, SUM(s.lost_buildings) AS lostBuildings, MAX(m.ended_at) AS lastPlayed
  FROM sides s JOIN matches m ON m.id = s.match_id JOIN players p ON p.id = s.player_id
  WHERE (m.dev = 0 OR :dev = 1)`;

/**
 * Match history in one SQLite file (`:memory:` for tests).
 *
 * A player is a random id and the last name they used. How they prove it is kept apart, in `credentials`, so a player
 * can later have several (or a new one) and keep their totals. A credential with no player has been forgotten: it is
 * never counted again, on any machine that still holds it.
 */
export class Store {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    this.migrate();
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, name TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS credentials (
        hash TEXT PRIMARY KEY, player_id TEXT REFERENCES players(id) ON DELETE SET NULL
      );
      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY, instance TEXT NOT NULL, ended_at INTEGER NOT NULL, mode TEXT NOT NULL,
        scenario TEXT NOT NULL, map_id TEXT NOT NULL, level TEXT, duration INTEGER NOT NULL,
        reason TEXT NOT NULL, dev INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sides (
        match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
        name TEXT NOT NULL COLLATE NOCASE, human INTEGER NOT NULL,
        won INTEGER NOT NULL, left_early INTEGER NOT NULL, score REAL NOT NULL,
        created_units INTEGER NOT NULL, created_buildings INTEGER NOT NULL,
        lost_units INTEGER NOT NULL, lost_buildings INTEGER NOT NULL,
        destroyed_units INTEGER NOT NULL, destroyed_buildings INTEGER NOT NULL,
        player_id TEXT REFERENCES players(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS sides_player ON sides(player_id);
      CREATE INDEX IF NOT EXISTS matches_ended ON matches(ended_at);
    `);
  }

  /** Databases from before player keys totalled by typed name. Their matches stay; nobody can prove which were theirs. */
  private migrate(): void {
    const columns = this.db.prepare('PRAGMA table_info(sides)').all().map((c) => c.name);
    if (!columns.includes('named')) return;
    this.db.exec(`
      BEGIN;
      CREATE TABLE players (id TEXT PRIMARY KEY, name TEXT NOT NULL);
      DROP INDEX IF EXISTS sides_name;
      ALTER TABLE sides DROP COLUMN named;
      ALTER TABLE sides ADD COLUMN player_id TEXT REFERENCES players(id) ON DELETE SET NULL;
      COMMIT;
    `);
  }

  /** The player a credential belongs to, made on their first recorded match; null for one that was forgotten. */
  private playerFor(credential: string, name: string): string | null {
    const known = this.db.prepare('SELECT player_id AS id FROM credentials WHERE hash = ?').get(credential) as { id: string | null } | undefined;
    if (known) {
      if (known.id) this.db.prepare('UPDATE players SET name = ? WHERE id = ?').run(name, known.id);
      return known.id;
    }
    const id = randomUUID();
    this.db.prepare('INSERT INTO players VALUES (?, ?)').run(id, name);
    this.db.prepare('INSERT INTO credentials VALUES (?, ?)').run(credential, id);
    return id;
  }

  /** Deletes a player and takes their name off old matches. False when the credential was never recorded. */
  forget(credential: string): boolean {
    const known = this.db.prepare('SELECT player_id AS id FROM credentials WHERE hash = ?').get(credential) as { id: string | null } | undefined;
    if (!known) return false;
    if (known.id) {
      this.db.exec('BEGIN');
      try {
        this.db.prepare('UPDATE sides SET name = ? WHERE player_id = ?').run(GUEST, known.id);
        this.db.prepare('DELETE FROM players WHERE id = ?').run(known.id);
        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      }
    }
    return true;
  }

  /**
   * Stores a match; false when one with this id is already there (a retried report). People without a credential are
   * stored as guests, and so are the sides of anyone holding more than one: playing yourself earns nothing.
   */
  addMatch(match: MatchReport): boolean {
    const insertMatch = this.db.prepare('INSERT OR IGNORE INTO matches VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const insertSide = this.db.prepare('INSERT INTO sides VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    this.db.exec('BEGIN');
    try {
      const { changes } = insertMatch.run(match.id, match.instance, match.endedAt, match.mode, match.scenario, match.mapId, match.level ?? null, match.duration, match.reason, Number(match.dev));
      if (changes) {
        for (const s of match.sides) {
          const alone = match.sides.filter((o) => o.credential === s.credential).length === 1;
          const player = s.credential && alone ? this.playerFor(s.credential, s.name) : null;
          insertSide.run(match.id, s.human && !player ? GUEST : s.name, Number(s.human), Number(s.won), Number(s.left), s.score, s.createdUnits, s.createdBuildings, s.lostUnits, s.lostBuildings, s.destroyedUnits, s.destroyedBuildings, player);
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
    const rows = this.db.prepare(`${TOTALS} GROUP BY p.id ORDER BY wins DESC, matches ASC, p.name ASC LIMIT :limit`).all({ dev: Number(dev), limit });
    return rows as unknown as PlayerTotals[];
  }

  player(id: string, dev = false): PlayerTotals | undefined {
    const row = this.db.prepare(`${TOTALS} AND p.id = :id GROUP BY p.id`).get({ dev: Number(dev), id });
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
