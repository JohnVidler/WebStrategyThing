// The entry file of a match worker (see matchWorker.ts). Plain JavaScript, so that the worker starts the same way
// however the server was started: it sets up tsx itself, then loads the TypeScript.
import { parentPort } from 'node:worker_threads';
import { register } from 'tsx/esm/api';

register();
const { runWorker } = await import('./matchWorker.ts');
runWorker(parentPort);
