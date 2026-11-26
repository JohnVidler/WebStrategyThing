import { describe, expect, it } from 'vitest';
import { PlaytestError, playtestDialogHtml, postPlaytest, roomPageUrl, startPlaytest } from '../src/leveleditor/playtest';

const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;

describe('play-test client', () => {
  it('posts the text and the fog option and returns the id', async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const fetcher = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response(JSON.stringify({ id: 'test-abc', warnings: ['w'] }), { status: 201 });
    }) as unknown as typeof fetch;
    const out = await postPlaytest('http://h/api/v1', '{"a":1}', { fog: false }, fetcher);
    expect(out).toEqual({ id: 'test-abc', warnings: ['w'] });
    expect(seen!.url).toBe('http://h/api/v1/dev/playtest');
    expect(JSON.parse(seen!.init.body as string)).toEqual({ text: '{"a":1}', fog: false });
  });

  it('turns refusals into messages: parser errors, no endpoint, rate limit, no server', async () => {
    const e422 = await postPlaytest('x', 't', { fog: true }, answer(422, { errors: ['No start.'] })).catch((e) => e as PlaytestError);
    expect(e422).toBeInstanceOf(PlaytestError);
    expect((e422 as PlaytestError).errors).toEqual(['No start.']);
    await expect(postPlaytest('x', 't', { fog: true }, answer(404, {}))).rejects.toThrow(/WST_DEV_TOOLS/);
    await expect(postPlaytest('x', 't', { fog: true }, answer(429, {}))).rejects.toThrow(/Too many/);
    await expect(postPlaytest('x', 't', { fog: true }, (async () => Promise.reject(new Error('down'))) as unknown as typeof fetch)).rejects.toThrow(/did not answer/);
  });

  it('opens the room for the kept level and returns its page address', async () => {
    const opened: string[] = [];
    const out = await startPlaytest('http://h/api/v1', 'text', { fog: true }, {
      fetch: answer(201, { id: 'test-1', warnings: [] }),
      origin: 'http://h',
      pathname: '/',
      openRoom: async (_base, id) => (opened.push(id), 'campaign-9'),
    });
    expect(opened).toEqual(['test-1']);
    expect(out.url).toBe(roomPageUrl('http://h', '/', 'campaign-9'));
    expect(out.url).toContain('?room=campaign-9');
  });

  it('the dialog shows fog off as checked only when fog is off', () => {
    expect(playtestDialogHtml(true)).not.toContain('checked');
    expect(playtestDialogHtml(false)).toContain('checked');
  });
});
