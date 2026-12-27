/**
 * Dev tools only: holds messages up as a bad network would, so its effect on the picture can be seen on a local server. A
 * WebSocket never loses or reorders messages: a lost packet shows as a delay that everything after it waits behind.
 */
import type { Hold } from './connection';

export interface Link {
  readonly name: string;
  /** Delay each way (ms), and the usual size of the changes in it. */
  readonly delay: number;
  readonly jitter: number;
  /** Share of messages held up for `spike` ms more (a packet sent again). */
  readonly loss: number;
  readonly spike: number;
}

export const LINKS: readonly Link[] = [
  { name: 'Off', delay: 0, jitter: 0, loss: 0, spike: 0 },
  { name: 'Mild (10 ms jitter)', delay: 20, jitter: 10, loss: 0, spike: 0 },
  { name: 'Wi-Fi (20 ms, 2% +120 ms)', delay: 30, jitter: 20, loss: 0.02, spike: 120 },
  { name: 'Poor (40 ms, 5% +200 ms)', delay: 60, jitter: 40, loss: 0.05, spike: 200 },
  { name: 'Awful (80 ms, 10% +400 ms)', delay: 120, jitter: 80, loss: 0.1, spike: 400 },
];

interface Held {
  due: number;
  run: () => void;
}

export class BadNetwork {
  link: Link = LINKS[0];
  private readonly queues: Record<'in' | 'out', Held[]> = { in: [], out: [] };

  /** `random` gives 0 to 1. */
  constructor(private readonly random: () => number = Math.random) {}

  readonly hold: Hold = (way, run) => {
    const queue = this.queues[way];
    const wait = this.wait();
    if (wait <= 0 && queue.length === 0) return run();
    const now = performance.now();
    // Never before the one ahead of it.
    const due = Math.max(now + wait, queue.length ? queue[queue.length - 1].due : 0);
    queue.push({ due, run });
    setTimeout(() => this.release(queue), due - now);
  };

  /** How long the next message takes (ms). */
  wait(): number {
    const { delay, jitter, loss, spike } = this.link;
    if (delay === 0) return 0;
    const swing = Math.abs(jitter * Math.sqrt(-2 * Math.log(1 - this.random())) * Math.cos(2 * Math.PI * this.random()));
    return delay + swing + (this.random() < loss ? spike : 0);
  }

  private release(queue: Held[]): void {
    // Timers may fire a touch early or out of step: go by the queue, and let the last timer empty it.
    const now = performance.now() + 1;
    while (queue.length && queue[0].due <= now) queue.shift()!.run();
    if (queue.length) setTimeout(() => this.release(queue), Math.max(1, queue[0].due - performance.now()));
  }
}
