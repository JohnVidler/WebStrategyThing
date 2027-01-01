import { parseServers, startService } from './service';

const { WST_HUB_TOKEN, WST_HUB_SERVERS, WST_HUB_OUTSIDE_SERVERS } = process.env;
const fail = (err: Error): never => {
  console.error(`${err.message}. Set WST_HUB_TOKEN, or WST_HUB_SERVERS as name=token,name=token (design-docs/networking/hub.md).`);
  process.exit(1);
};
const servers = () => [...parseServers(WST_HUB_SERVERS, true), ...parseServers(WST_HUB_OUTSIDE_SERVERS, false)];

const service = await Promise.resolve().then(() => startService({
  token: WST_HUB_TOKEN || undefined,
  servers: servers(),
  database: process.env.WST_HUB_DB ?? './data/hub.db',
  port: Number(process.env.PORT ?? 8090),
  host: process.env.HOST,
})).catch(fail);
console.log(`WebStrategyThing hub service listening on http://localhost:${service.port}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void service.close().then(() => process.exit(0)));
