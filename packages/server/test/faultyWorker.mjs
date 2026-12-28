// The real match worker, made to fail on demand: a player who takes one of these names gets that fault.
import { parentPort } from 'node:worker_threads';
import { register } from 'tsx/esm/api';

register();
const { runWorker } = await import('../src/matchWorker.ts');
const rooms = runWorker(parentPort);

parentPort.on('message', (message) => {
  if (message.t !== 'message' || message.msg.t !== 'setName') return;
  switch (message.msg.name) {
    case '__throw': // an error nothing catches
      setTimeout(() => {
        throw new Error('made to fail');
      });
      break;
    case '__oom': {
      const hoard = [];
      for (;;) hoard.push(new Array(100_000).fill({}));
    }
    case '__hang':
      for (;;);
    case '__busy': // most of the time, but still answering
      setInterval(() => {
        for (const until = Date.now() + 90; Date.now() < until; );
      }, 100);
      break;
    case '__end': // the match closes itself, as when its closing count runs out
      rooms.get(message.room).match.close('ended');
      break;
  }
});
