import { startService } from './service';

const token = process.env.WST_HUB_TOKEN ?? '';
if (token.length < 8) {
  console.error('Set WST_HUB_TOKEN (at least 8 characters): game servers send it to report to this service.');
  process.exit(1);
}

const service = await startService({
  token,
  database: process.env.WST_HUB_DB ?? './data/hub.db',
  port: Number(process.env.PORT ?? 8090),
  host: process.env.HOST,
});
console.log(`WebStrategyThing hub service listening on http://localhost:${service.port}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void service.close().then(() => process.exit(0)));
