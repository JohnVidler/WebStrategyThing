import { ASSET_QUERY } from './version';
import { playSound, sound } from './sound';
import { log } from './consoleLog';

/** What the background music should suit. */
export type MusicContext = 'menu' | 'idle' | 'combat' | 'credits';

interface Track {
  file: string;
  name: string;
  composer: string;
  url: string;
  tags: string[];
}

const FADE_MS = 1500;
/** The slower cross-fade into and out of the credits track. */
const CREDITS_FADE_MS = 3000;
/** Longest random silence before an idle track starts. */
const IDLE_PAUSE_MS = 6000;
/** The music's share of its volume while a mission's voice is speaking, and how long it takes to go down and to come back. */
const DUCK_LEVEL = 0.25;
const DUCK_DOWN_MS = 400;
const DUCK_UP_MS = 1000;
const STORAGE_KEY = 'wst-music';
/** How long the music takes to fade out before a game session starts. */
const LEAVE_FADE_MS = 450;
const HANDOFF_KEY = 'wst-music-handoff';
/** A track left by the previous page is only carried on if the new page loads within this many seconds. */
const HANDOFF_MAX_S = 20;

interface Handoff {
  file: string;
  /** What the music suited when the page was left. */
  ctx?: MusicContext;
  time: number;
  at: number;
}

interface Saved {
  muted: boolean;
  volume: number;
}

function loadSaved(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<Saved>;
    return { muted: v.muted === true, volume: typeof v.volume === 'number' ? Math.min(1, Math.max(0, v.volume)) : 0.4 };
  } catch {
    return { muted: false, volume: 0.4 };
  }
}

/** One playing track: its element and where its fade (0..1) is heading. */
interface Voice {
  audio: HTMLAudioElement;
  gain: number;
  target: number;
  /** The next track has already been started from this one. */
  handedOver: boolean;
}

/**
 * Background music chosen by game context from the server's tagged track list.
 * A track that suits the new context keeps playing; otherwise the next, random
 * fitting track cross-fades in over the current one. The same happens shortly
 * before a track ends. Does nothing at all if the server has no music.
 */
let instance: MusicPlayer | undefined;

/** Moves the widget into `slot` (e.g. a toolbar), or back where it started when `slot` is null. */
export function placeMusic(slot: HTMLElement | null): void {
  instance?.mountIn(slot);
}

/** Quickly fades the music out (for a page change that would cut it dead), then resolves. */
export function fadeOutMusic(): Promise<void> {
  return instance?.fadeOut() ?? Promise.resolve();
}

/** The running music player, for the options screen. */
export function musicPlayer(): MusicPlayer | undefined {
  return instance;
}

export class MusicPlayer {
  private tracks: Track[] = [];
  private context: MusicContext = 'menu';
  private current: Track | undefined;
  /** A campaign's chosen track id; it plays instead of the context's tracks while it is one the server lists. */
  private preferred: string | undefined;
  /** Every sounding voice; the last is the newest, the others are fading out. */
  private voices: Voice[] = [];
  private readonly saved = loadSaved();
  private ticker: number | undefined;
  /** Timer for the silence before idle music starts. */
  private pause: number | undefined;
  /** The newest track is faded out but kept, waiting to see whether a fight comes to anything. */
  private held = false;
  /** Turned down under a mission's voice: where the level is heading, and where it is. */
  private duckTarget = 1;
  private duckGain = 1;
  private failures = 0;
  private lastNudge = 0;
  private gestured = false;
  /** A page change is under way: the fade is quick and no new track is started. */
  private leaving = false;
  /** Length of the cross-fade now under way; back to FADE_MS once it ends. */
  private fadeMs = FADE_MS;
  private readonly label: HTMLElement;
  private readonly toggle: HTMLButtonElement;
  private readonly next: HTMLButtonElement;
  private readonly root: HTMLElement;

  /** `dock`: sit in the side panel, above the designs bar, instead of floating bottom-right. */
  constructor(
    private readonly apiBase: string,
    private readonly dock = false,
  ) {
    instance = this;
    this.root = document.createElement('div');
    this.root.className = 'music';
    this.root.hidden = true;
    this.toggle = document.createElement('button');
    this.toggle.className = 'music-toggle';
    this.toggle.onclick = () => this.setMuted(!this.saved.muted);
    this.label = document.createElement('span');
    this.label.className = 'music-label';
    // Sound effects follow the mute button but have their own volume (set in Options).
    sound.setMuted(this.saved.muted);
    // Skip: menu screens only (the docked in-match widget stays minimal). Cross-fades like any track change.
    this.next = document.createElement('button');
    this.next.className = 'music-next';
    this.next.textContent = '⏭';
    this.next.title = 'Next track';
    this.next.setAttribute('aria-label', 'Next track');
    this.next.hidden = dock;
    this.next.onclick = () => this.skip();
    this.root.append(this.toggle, this.next, this.label);
    // Docked in the left pane, just above the player and session line (the pane's bottom stack).
    const bar = dock ? document.querySelector('#panel > header') : null;
    if (bar) {
      this.root.classList.add('docked');
      bar.before(this.root);
    } else {
      document.body.append(this.root);
    }
    this.renderToggle();
    // Capture phase on the window, so nothing in the page can swallow the gesture.
    window.addEventListener('pagehide', this.onPageHide);
    for (const type of ['pointerdown', 'mousedown', 'touchend', 'keydown', 'click'])
      window.addEventListener(type, this.onGesture, true);
  }

  get muted(): boolean {
    return this.saved.muted;
  }

  setMuted(muted: boolean): void {
    this.saved.muted = muted;
    this.save();
    sound.setMuted(muted);
    if (!muted) playSound('music.unmute');
    this.applyVolume();
    if (!muted) for (const v of this.voices) if (v.audio.paused) void v.audio.play().catch(() => undefined);
    this.renderToggle();
  }

  get volume(): number {
    return this.saved.volume;
  }

  setVolume(volume: number): void {
    this.saved.volume = Math.min(1, Math.max(0, volume));
    this.save();
    this.applyVolume();
  }

  /** Fades everything out in LEAVE_FADE_MS; the next page picks the track up and fades it back in. */
  fadeOut(): Promise<void> {
    if (!this.voices.some((v) => !v.audio.paused && v.gain > 0)) return Promise.resolve();
    window.clearTimeout(this.pause);
    this.onPageHide(); // the faded-out voice will be gone by the time the page unloads
    this.leaving = true;
    for (const v of this.voices) v.target = 0;
    this.startTicker();
    return new Promise((done) => window.setTimeout(done, LEAVE_FADE_MS));
  }

  private home: { parent: Node; next: Node | null } | undefined;

  mountIn(slot: HTMLElement | null): void {
    if (slot) {
      this.home ??= { parent: this.root.parentNode!, next: this.root.nextSibling };
      slot.append(this.root);
      this.root.classList.add('inbar');
    } else if (this.home) {
      const { parent, next } = this.home;
      parent.insertBefore(this.root, next && next.parentNode === parent ? next : null);
      this.root.classList.remove('inbar');
      this.home = undefined;
    }
  }

  /** Fetches the track list; call once. Starts playing straight away if there is any. */
  async load(): Promise<void> {
    // The server may still be starting: try a few times before giving up.
    for (let attempt = 0; attempt < 4 && !this.tracks.length; attempt++) {
      try {
        const res = await fetch(`${this.apiBase}/music`);
        if (res.ok) this.tracks = (await res.json()) as Track[];
        else break;
      } catch {
        await new Promise((done) => setTimeout(done, 3000));
      }
    }
    if (!this.tracks.length) return;
    this.root.hidden = false;
    if (!this.resume()) this.playNext();
  }

  /** Ids of the tracks the server lists (empty until loaded). */
  get trackIds(): string[] {
    return this.tracks.map((t) => t.file);
  }

  /** Plays the track with this id (a campaign's or level's music) in every context until cleared; an id the server does not list is ignored. */
  prefer(id: string | undefined): void {
    if (id === this.preferred) return;
    this.preferred = id;
    if (!this.tracks.length || this.current?.file === id || (!id && this.current?.tags.includes(this.context))) return;
    if (id && !this.tracks.some((t) => t.file === id)) return;
    this.playNext(true);
  }

  /**
   * Fades the current track out without dropping it, or fades it back in. Does nothing where combat would not
   * change the track anyway (a campaign's own track, or one that suits combat too).
   */
  hold(on: boolean): void {
    const held = on && !this.preferredTrack() && !this.current?.tags.includes('combat');
    if (held === this.held || this.leaving) return;
    this.held = held;
    const voice = this.voices[this.voices.length - 1];
    // During the silence between idle tracks the newest voice is finished with: leave it fading.
    if (!voice || this.pause !== undefined) return;
    voice.target = held ? 0 : 1;
    this.startTicker();
  }

  /** Turns the music down while a mission's voice is speaking, or back up. Whatever plays or starts meanwhile is as quiet. */
  duck(on: boolean): void {
    const target = on ? DUCK_LEVEL : 1;
    if (target === this.duckTarget) return;
    this.duckTarget = target;
    this.startTicker();
  }

  setContext(context: MusicContext): void {
    this.nudge();
    if (context === this.context) return;
    const from = this.context;
    this.context = context;
    if (context === 'credits' || from === 'credits') this.fadeMs = CREDITS_FADE_MS;
    log.debug(2, () => `music: context ${from} -> ${context}`);
    if (!this.tracks.length) return;
    if (this.preferredTrack()) return; // a campaign track plays whatever the context
    // Leaving the menu for a match: switch even if the menu track would fit, so it does not fade into itself.
    if (this.current?.tags.includes(context) && !(from === 'menu' && this.hasOtherCandidate())) return;
    // Something is sounding (e.g. the menu track carried into the match): cross-fade straight
    // into the new context's track instead of fading out and waiting in silence.
    this.playNext(this.voices.some((v) => v.target > 0 && !v.audio.paused));
  }

  /**
   * Called often by the game: if the newest track was refused at autoplay and the page
   * has since been interacted with (the click may never have reached our listeners),
   * start it now.
   */
  private nudge(): void {
    const voice = this.voices[this.voices.length - 1];
    const now = performance.now();
    if (!voice?.audio.paused || voice.audio.error || now - this.lastNudge < 1000) return;
    this.lastNudge = now;
    this.start(voice);
  }

  private hasOtherCandidate(): boolean {
    return this.candidates().some((t) => t !== this.current);
  }

  /** The player's "next" button: cross-fades to another fitting track straight away (no idle pause). */
  skip(): void {
    if (this.leaving) return;
    this.changeTrack();
  }

  /** Cross-fades to a different fitting track, if there is one. */
  private changeTrack(): void {
    if (this.hasOtherCandidate()) this.playNext(true);
  }

  private preferredTrack(): Track | undefined {
    return this.preferred ? this.tracks.find((t) => t.file === this.preferred) : undefined;
  }

  private candidates(): Track[] {
    const chosen = this.preferredTrack();
    if (chosen) return [chosen];
    // Fall back to idle music if nothing carries the tag (e.g. no combat tracks).
    const fit = this.tracks.filter((t) => t.tags.includes(this.context));
    return fit.length ? fit : this.tracks.filter((t) => t.tags.includes('idle'));
  }

  /**
   * Starts a random fitting track, fading it in while everything already playing fades out.
   * Idle music waits a random pause (up to IDLE_PAUSE_MS) first; other contexts start at once.
   */
  private playNext(immediate = false): void {
    window.clearTimeout(this.pause);
    this.pause = undefined;
    if (this.context === 'idle' && !immediate && this.candidates().length) {
      for (const v of this.voices) v.target = 0;
      if (this.voices.length) this.startTicker();
      this.pause = window.setTimeout(() => {
        this.pause = undefined;
        this.playNext(true);
      }, Math.random() * IDLE_PAUSE_MS);
      return;
    }
    const options = this.candidates();
    if (!options.length) return;
    // Avoid an immediate repeat when there is a choice.
    const pool = options.length > 1 ? options.filter((t) => t !== this.current) : options;
    this.startVoice(pool[Math.floor(Math.random() * pool.length)]);
  }

  /** Remembers what is playing so the next page (menu to match) can carry on from the same point. */
  private readonly onPageHide = (): void => {
    if (this.leaving) return;
    const voice = this.voices[this.voices.length - 1];
    if (!this.current || !voice || voice.audio.paused || !Number.isFinite(voice.audio.currentTime)) return;
    try {
      const handoff: Handoff = { file: this.current.file, ctx: this.context, time: voice.audio.currentTime, at: Date.now() };
      sessionStorage.setItem(HANDOFF_KEY, JSON.stringify(handoff));
    } catch {
      // Not persisted; the next page just picks its own track.
    }
  };

  /** Continues the track the previous page was playing, if it was left a moment ago. Returns whether it did. */
  private resume(): boolean {
    let handoff: Handoff | undefined;
    try {
      handoff = JSON.parse(sessionStorage.getItem(HANDOFF_KEY) ?? 'null') as Handoff | null ?? undefined;
      sessionStorage.removeItem(HANDOFF_KEY);
    } catch {
      return false;
    }
    if (!handoff || typeof handoff.file !== 'string' || typeof handoff.time !== 'number' || typeof handoff.at !== 'number') return false;
    const gap = (Date.now() - handoff.at) / 1000;
    if (gap < 0 || gap > HANDOFF_MAX_S) return false;
    const track = this.tracks.find((t) => t.file === handoff.file);
    if (!track || this.preferredTrack()) return false;
    this.startVoice(track, handoff.time + gap);
    // Back at the menu from a match: the carried-over track may not suit it, so cross-fade into a menu track.
    // Also when it fits but came from a match: the same track would sound like fading into itself.
    if (!this.dock && (!track.tags.includes(this.context) || (handoff.ctx && handoff.ctx !== this.context))) this.changeTrack();
    return true;
  }

  /** Starts `track` (from `from` seconds, at fade level `gain`), fading every other voice out. */
  private startVoice(track: Track, from = 0, gain = 0): void {
    this.current = track;
    log.debug(2, () => `music: playing ${track.file}`);
    this.showCredit(track);

    for (const v of this.voices) v.target = 0;
    const audio = new Audio(`${this.apiBase}/music/${encodeURIComponent(track.file)}${ASSET_QUERY}`);
    if (from > 0) audio.addEventListener('loadedmetadata', () => { if (from < audio.duration - 2) audio.currentTime = from; }, { once: true });
    const voice: Voice = { audio, gain, target: this.held ? 0 : 1, handedOver: false };
    this.voices.push(voice);
    const handOver = () => {
      if (this.leaving || voice.handedOver || voice !== this.voices[this.voices.length - 1]) return;
      voice.handedOver = true;
      this.playNext();
    };
    voice.audio.onended = handOver;
    // Cross-fade into the next track as this one runs out.
    voice.audio.ontimeupdate = () => {
      const left = voice.audio.duration - voice.audio.currentTime;
      if (Number.isFinite(left) && left <= FADE_MS / 1000) handOver();
    };
    voice.audio.onplaying = () => {
      this.failures = 0;
      this.root.classList.remove('blocked');
    };
    voice.audio.onerror = () => {
      this.drop(voice);
      // A bad file: try another, but give up once everything has failed in a row.
      if (++this.failures < this.tracks.length) this.playNext(true);
    };
    this.applyVolume();
    this.start(voice);
    this.startTicker();
  }

  private showCredit(track: Track): void {
    this.label.textContent = '';
    const text = document.createTextNode(`♪ ${track.name}${track.composer ? ` — ${track.composer}` : ''}`);
    if (track.url) {
      const link = document.createElement('a');
      link.href = track.url;
      link.target = '_blank';
      link.rel = 'noopener';
      link.append(text);
      this.label.append(link);
    } else {
      this.label.append(text);
    }
  }

  /**
   * Browsers only allow audio once the page has had a click or key press. Until then
   * nothing is started (a refused play() is handled differently by each browser: Chrome
   * rejects, Firefox leaves it pending); the first gesture starts the newest track.
   */
  private start(voice: Voice): void {
    if (!this.activated()) {
      this.root.classList.add('blocked');
      return;
    }
    voice.audio.play().then(
      () => this.root.classList.remove('blocked'),
      (err: unknown) => {
        if (!this.voices.includes(voice)) return; // superseded or dropped meanwhile
        console.warn('Music could not start:', err);
        this.root.classList.add('blocked');
      },
    );
  }

  private activated(): boolean {
    return this.gestured || (navigator.userActivation?.hasBeenActive ?? false);
  }

  /** The page was just clicked or typed into: start whatever should be playing. */
  private readonly onGesture = (): void => {
    this.gestured = true;
    const voice = this.voices[this.voices.length - 1];
    if (voice?.audio.paused) this.start(voice);
  };

  private startTicker(): void {
    if (this.ticker !== undefined) return;
    let last = performance.now();
    this.ticker = window.setInterval(() => {
      const now = performance.now();
      const step = (now - last) / (this.leaving ? LEAVE_FADE_MS : this.fadeMs);
      if (this.duckGain > this.duckTarget) this.duckGain = Math.max(this.duckTarget, this.duckGain - (now - last) / DUCK_DOWN_MS);
      else this.duckGain = Math.min(this.duckTarget, this.duckGain + (now - last) / DUCK_UP_MS);
      last = now;
      for (const v of [...this.voices]) {
        if (v.gain < v.target) v.gain = Math.min(v.target, v.gain + step);
        else if (v.gain > v.target) v.gain = Math.max(v.target, v.gain - step);
        if (v.target === 0 && v.gain === 0 && !(this.held && !this.leaving && v === this.voices[this.voices.length - 1])) this.drop(v);
      }
      this.applyVolume();
      if (this.duckGain === this.duckTarget && this.voices.every((v) => v.gain === v.target)) {
        window.clearInterval(this.ticker);
        this.ticker = undefined;
        this.fadeMs = FADE_MS;
      }
    }, 50);
  }

  private drop(voice: Voice): void {
    voice.audio.onended = voice.audio.ontimeupdate = voice.audio.onerror = null;
    voice.audio.pause();
    voice.audio.removeAttribute('src');
    voice.audio.load();
    this.voices = this.voices.filter((v) => v !== voice);
  }

  private applyVolume(): void {
    for (const v of this.voices) v.audio.volume = this.saved.muted ? 0 : this.saved.volume * v.gain * this.duckGain;
  }

  private renderToggle(): void {
    this.toggle.textContent = this.saved.muted ? '🔇' : '🔊';
    this.toggle.title = this.saved.muted ? 'Unmute music' : 'Mute music';
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.saved));
    } catch {
      // Not persisted; fine.
    }
  }
}
