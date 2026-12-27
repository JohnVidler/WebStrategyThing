/*
 * The one voiced line on this machine: a mission's recording, or a line played again from the Comms panel. Starting one
 * stops the last with a short fade. A mission's line shows for half a second before its voice starts (`delayMs`; the
 * server leaves as long after it). From then until a second after the voice ends the music is turned down (`duck`), so
 * it stays down through a back and forth. While a line sounds, the sound player holds unit and operator voices back
 * (`SoundPlayer.speak`). The game never waits for any of this.
 */
import type { SoundHandle } from './sound';

export const FADE_MS = 80;
/** How long the music stays down after the last voice ends. */
export const DUCK_AFTER_MS = 1000;

export interface VoiceHost {
  /** Plays the recording; `onEnd` is called when it stops, for any reason. */
  play(tag: string, onEnd: () => void): SoundHandle | undefined;
  /** Whether the recording would be heard: if not, the music is left alone. */
  canPlay(tag: string): boolean;
  /** Turns the music down, or back up. */
  duck(on: boolean): void;
  /** Loading for a line that is not ready to play; undefined when there is nothing to wait for. */
  load?(tag: string): Promise<void> | undefined;
}

export class CommsVoice {
  private handle: SoundHandle | undefined;
  private startTimer = 0;
  private duckTimer = 0;
  private ducked = false;
  /** Counts lines, so one that finishes loading after another has taken over stays quiet. */
  private turn = 0;

  constructor(private readonly host: VoiceHost) {}

  /** A tag with no recording plays nothing. */
  speak(tag: string | undefined, delayMs = 0): void {
    this.stop();
    if (!tag) return;
    if (this.host.canPlay(tag)) this.duck();
    const loading = this.host.load?.(tag);
    const turn = this.turn;
    const go = (): void => {
      if (loading) void loading.then(() => turn === this.turn && this.start(tag));
      else this.start(tag);
    };
    if (delayMs > 0) this.startTimer = setTimeout(go, delayMs) as unknown as number;
    else go();
  }

  stop(): void {
    this.turn++;
    clearTimeout(this.startTimer);
    this.handle?.stop(FADE_MS);
    this.handle = undefined;
    this.release();
  }

  private start(tag: string): void {
    const handle = this.host.play(tag, () => {
      if (this.handle !== handle) return; // another line has taken over
      this.handle = undefined;
      this.release();
    });
    this.handle = handle;
    if (handle) this.duck();
    else this.release();
  }

  private duck(): void {
    clearTimeout(this.duckTimer);
    this.ducked = true;
    this.host.duck(true);
  }

  private release(): void {
    if (!this.ducked) return;
    clearTimeout(this.duckTimer);
    this.duckTimer = setTimeout(() => {
      this.ducked = false;
      this.host.duck(false);
    }, DUCK_AFTER_MS) as unknown as number;
  }
}
