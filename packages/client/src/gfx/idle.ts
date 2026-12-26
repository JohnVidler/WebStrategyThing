/**
 * Work that can wait for a quiet moment, done in the order asked for, a few at a time: pictures of designs, which are asked
 * for by the dozen when a list is built and would stall a frame if drawn there and then.
 */

/** Calls back when the browser has nothing better to do, or soon in any case. */
export function whenIdle(run: () => void): void {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 60 });
  else setTimeout(run, 16);
}

export class IdleQueue {
  private readonly jobs: (() => void)[] = [];
  private asked = false;

  /** `ms` is how long one quiet moment is used for: no job is started after it, but one is always done. */
  constructor(private readonly ms = 4, private readonly schedule: (run: () => void) => void = whenIdle, private readonly now: () => number = () => performance.now()) {}

  get length(): number {
    return this.jobs.length;
  }

  add<T>(job: () => T | Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.jobs.push(() => {
        try {
          // What a job leaves to be done elsewhere (encoding a PNG) is not waited for.
          resolve(job());
        } catch (err) {
          reject(err);
        }
      });
      this.ask();
    });
  }

  private ask(): void {
    if (this.asked || !this.jobs.length) return;
    this.asked = true;
    this.schedule(() => {
      this.asked = false;
      const from = this.now();
      do this.jobs.shift()?.();
      while (this.jobs.length && this.now() - from < this.ms);
      this.ask();
    });
  }
}
