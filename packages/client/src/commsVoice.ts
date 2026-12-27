/*
 * The one voiced line on this machine: a mission's recording, or a line played again from the Comms panel. Starting one
 * stops the last with a short fade. While it sounds, the sound player holds unit and operator voices back
 * (`SoundPlayer.speaking`).
 */
import type { SoundHandle } from './sound';

export const FADE_MS = 80;

export class CommsVoice {
  private handle: SoundHandle | undefined;

  constructor(private readonly play: (tag: string) => SoundHandle | undefined) {}

  /** A tag with no recording plays nothing. */
  speak(tag: string | undefined): void {
    this.stop();
    if (tag) this.handle = this.play(tag);
  }

  stop(): void {
    this.handle?.stop(FADE_MS);
    this.handle = undefined;
  }
}
