import { DEFAULT_PORT } from '@wst/engine';
import { startServer } from './server';

/** How long a shutdown may take before the process ends anyway (`docker stop` kills after 10 s). */
const SHUTDOWN_MS = 8000;

void startServer(Number(process.env.PORT ?? DEFAULT_PORT)).then((server) => {
  // Stopping the matches sends what results they have to the hub, and takes this server out of its list.
  const stop = () => {
    console.log('shutting down');
    setTimeout(() => process.exit(1), SHUTDOWN_MS).unref();
    void server.close().finally(() => process.exit(0));
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
});
