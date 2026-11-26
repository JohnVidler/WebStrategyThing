import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { CAMPAIGN_ID, isImageName } from '@wst/engine';
import { CAMPAIGNS_DIR } from './campaign';

/**
 * `GET <api>/campaigns/<campaign>/images/<file>`: the pictures a campaign shows (its banner, level briefings, the ending), read-only,
 * from `campaigns/<campaign>/images/`. Only a plain file name with a png, jpg or webp extension is served, from inside that folder
 * (symbolic links that leave it are refused), up to 1 MB. There is no listing. Not gated by dev tools: the campaign list is not either.
 */
export const MAX_IMAGE_BYTES = 1024 * 1024;

const TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

const inside = (root: string, path: string): boolean => path.startsWith(root + sep);

/** Answers the request (404 for anything that is not a servable image, 413 for one over the cap). Never throws. */
export async function sendCampaignImage(req: IncomingMessage, res: ServerResponse, campaign: string, name: string, dir = CAMPAIGNS_DIR): Promise<void> {
  const refuse = (status: number): void => {
    res.writeHead(status, { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }).end();
  };
  const type = TYPES[extname(name).toLowerCase()];
  if (!CAMPAIGN_ID.test(campaign) || !isImageName(name) || !type) return refuse(404);
  try {
    const folder = await realpath(resolve(dir, campaign, 'images'));
    const path = await realpath(resolve(folder, name));
    if (!inside(folder, path)) return refuse(404);
    const info = await stat(path);
    if (!info.isFile()) return refuse(404);
    if (info.size > MAX_IMAGE_BYTES) return refuse(413);
    const etag = `"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
    const headers = { 'content-type': type, 'cache-control': 'public, no-cache', etag, 'x-content-type-options': 'nosniff' };
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers).end();
      return;
    }
    res.writeHead(200, { ...headers, 'content-length': info.size });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(path).on('error', () => res.destroy()).pipe(res);
  } catch {
    if (!res.headersSent) refuse(404);
    else res.destroy();
  }
}
