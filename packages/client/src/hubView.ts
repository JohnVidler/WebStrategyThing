/*
 * What the Multiplayer screen shows from the hub: other servers' games, and the Stats tab. No DOM, so tests can drive
 * it. Everything here came from other people (names, titles, addresses): escape it all.
 */
import type { HubRecords, RemoteGame } from '@wst/hub/protocol';
import { GAME_MODES, MAPS, parseGameMode, parseScenario } from '@wst/engine';
import type { RoomInfo } from './lobby';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** A server as players see it: its host and port, except that a developer's machine name is nobody's business. */
export function serverName(url: string, dev: boolean): string {
  if (dev) return 'Development Instance';
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** The page on another server that joins one of its rooms; undefined for anything but a web address. */
export function joinUrl(server: string, room: string): string | undefined {
  try {
    const url = new URL(server);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
    url.search = `?room=${encodeURIComponent(room)}`;
    url.hash = '';
    return url.href;
  } catch {
    return undefined;
  }
}

/** Other servers' games as room list rows. `example` rows (dev tools) cannot be joined. */
export function remoteRooms(games: readonly RemoteGame[], example = false): RoomInfo[] {
  return games.flatMap((g) => {
    const href = joinUrl(g.url, g.room);
    if (!href) return [];
    return [
      {
        // Room ids are only unique on their own server.
        name: `${g.instance}/${g.room}`,
        title: g.title,
        mapId: g.mapId,
        mapName: g.mapName,
        mode: parseGameMode(g.mode),
        scenario: parseScenario(g.scenario),
        width: g.width,
        height: g.height,
        players: g.players,
        capacity: g.capacity,
        over: g.over,
        elapsed: g.elapsed,
        paused: g.paused,
        lobby: g.lobby,
        scores: [],
        remote: { href, host: serverName(g.url, g.dev), dev: g.dev, trusted: g.trusted },
        ...(example && { example: true }),
      },
    ];
  });
}

/** `1h 05m`, `12m`, `45s`. */
export function playTime(seconds: number): string {
  if (seconds < 60) return `${Math.floor(seconds)}s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

const modeName = (mode: string) => GAME_MODES.find((m) => m.id === mode)?.name ?? mode;

const table = (head: readonly string[], rows: readonly (readonly string[])[], empty: string): string =>
  rows.length
    ? `<table class="records-table"><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    : `<p class="muted">${empty}</p>`;

/** Names are not unique, so a few characters of the player's id tell two of the same apart. */
const playerTag = (id: string) => ` <span class="muted">#${esc(id.slice(0, 4).toUpperCase())}</span>`;

/** The body of the Stats tab. */
export function recordsHtml(records: HubRecords): string {
  if (!records.reachable) return '<p class="muted">Stats are not available just now. They will appear here when the stats server answers.</p>';
  const leaders = records.players.map((p, i) => [`${i + 1}`, esc(p.name) + playerTag(p.id), `${p.wins}`, `${p.matches}`, playTime(p.seconds), `${p.destroyedUnits}`, `${p.destroyedBuildings}`]);
  const matches = records.matches.map((m) => {
    const where = m.level ?? MAPS.find((map) => map.id === m.mapId)?.name ?? m.mapId;
    const winners = m.winners.length ? m.winners.map(esc).join(', ') : 'Draw';
    return [new Date(m.endedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), esc(modeName(m.mode)), esc(where), `${m.players.map(esc).join(', ')}`, winners, playTime(m.duration)];
  });
  const servers = records.servers.map((s) => [
    `${esc(serverName(s.url, s.dev))}${s.current ? ' <span class="mode-tag">this server</span>' : ''}${s.dev && !s.current ? ' <span class="mode-tag unstable">may be unavailable</span>' : ''}`,
    `${s.players}`,
  ]);
  return `<h3>Leaderboard</h3>${table(['#', 'Player', 'Wins', 'Matches', 'Time played', 'Units destroyed', 'Buildings destroyed'], leaders, 'Nobody on the board yet: turn on Keep my stats under Player and finish a match to appear here.')}
    <h3>Recent matches</h3>${table(['Date', 'Type', 'Map', 'Players', 'Winner', 'Length'], matches, 'No finished matches yet.')}
    <h3>Servers online</h3>${table(['Server', 'Players'], servers, 'No servers are reporting.')}
    <p class="muted"><small>Only players who chose to keep their stats (under Player) are counted. Everyone else is listed as Guest.</small></p>`;
}
