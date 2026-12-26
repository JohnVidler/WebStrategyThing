import { describe, expect, it } from 'vitest';
import type { RemoteGame } from '@wst/hub/protocol';
import { joinUrl, playTime, recordsHtml, remoteRooms } from '../src/hubView';

const game: RemoteGame = { instance: 'eu', url: 'https://eu.example.com/', dev: false, trusted: true, room: 'room-1', title: 'Game', mapId: 'crossroads', mapName: 'Crossroads', mode: 'versus', scenario: 'standard', players: 1, capacity: 4, lobby: true, over: false, paused: false, width: 64, height: 64, elapsed: 0 };

describe('games on other servers', () => {
  it('link to the other server’s page', () => {
    expect(joinUrl('https://eu.example.com', 'room-1')).toBe('https://eu.example.com/?room=room-1');
    expect(joinUrl('https://example.com/game/?x=1#y', 'a b')).toBe('https://example.com/game/?room=a%20b');
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'nonsense']) expect(joinUrl(bad, 'room-1')).toBeUndefined();
  });

  it('do not show a developer server’s address', () => {
    expect(remoteRooms([{ ...game, dev: true }])[0].remote?.host).toBe('Development Instance');
  });

  it('become rows that cannot clash with local ones, and are dropped without a usable link', () => {
    const rows = remoteRooms([game, { ...game, url: 'javascript:alert(1)' }]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: 'eu/room-1', remote: { href: 'https://eu.example.com/?room=room-1', host: 'eu.example.com', dev: false, trusted: true } });
  });
});

describe('the Stats tab', () => {
  it('escapes what players and servers typed', () => {
    const player = { id: '4f2a-1', name: '<img src=x>', matches: 1, wins: 1, seconds: 75, destroyedUnits: 0, destroyedBuildings: 0, lostUnits: 0, lostBuildings: 0, lastPlayed: 0 };
    const html = recordsHtml({ configured: true, reachable: true, players: [player], matches: [{ endedAt: 0, mode: '<b>', scenario: 'standard', mapId: '<i>', duration: 5, winners: ['<u>'], players: ['<s>'] }], servers: [] });
    expect(html).not.toMatch(/<(img|b|i|u|s)\b[ >]/);
    expect(html).toContain('&lt;img src=x&gt;');
    expect(html).toContain('#4F2A');
  });

  it('says so when the hub cannot be reached', () => {
    expect(recordsHtml({ configured: true, reachable: false, players: [], matches: [], servers: [] })).toContain('not available');
  });

  it('shows play time briefly', () => {
    expect([playTime(45), playTime(720), playTime(3900)]).toEqual(['45s', '12m', '1h 05m']);
  });
});
