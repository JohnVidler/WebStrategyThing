/**
 * How long a frame may spend building (models, meshes of terrain): work is done while there is time left, and what does not
 * fit waits for a later frame. One thing is always allowed, so that everything gets built in the end.
 */
export class Budget {
  private spent = 0;

  constructor(private readonly ms = Infinity, private readonly now: () => number = () => performance.now()) {}

  /** A new frame. */
  begin(): void {
    this.spent = 0;
  }

  affords(): boolean {
    return this.spent === 0 || this.spent < this.ms;
  }

  run<T>(work: () => T): T {
    const from = this.now();
    try {
      return work();
    } finally {
      // A clock too coarse to see it (Firefox counts whole ms) must not make the work free.
      this.spent += Math.max(this.now() - from, 0.5);
    }
  }
}
