import { ASSET_QUERY } from './version';
import { GROUP_CAPS, GROUP_NAMES, slotOf, SoundBudget, type Slot } from './soundBudget';
import { clipKind, heldBack, pick, rollVolume, SoundBank, spatialise, volumeAt, type Pool, type SoundFileInfo, type SoundManifest } from './soundbank';

const STORAGE_KEY = 'wst-sfx';
/** Quiet downloads at once: few, so they stay out of the way of everything else the page asks for. */
const QUIET_AT_ONCE = 4;
/** Seconds a looping bed takes to ease to a new level (`SoundHandle.setLevel`). */
const LEVEL_EASE_S = 1;
/** World one-shots start up to this much late, at random, so a tick's worth of them does not land as one thud. */
const SPREAD_S = 0.08;
/** How long the dev tools pretend a tag with no audio yet would sound. */
const PRETEND_MS = 600;

/** What became of a request to play, for the dev tools: asked for, then played or dropped by one of the limits. */
export type SoundOutcome = 'asked' | 'played' | 'cooldown' | 'voices' | 'budget';

interface Saved {
  volume: number;
  /** Unit voices (the `voice.*` tags) on top of the effects volume, 0..1. */
  voice: number;
  /** The operator's announcements (alerts, building and match calls) on top of the effects volume, 0..1. */
  operator: number;
}

function loadSaved(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<Saved>;
    return { volume: typeof v.volume === 'number' ? Math.min(1, Math.max(0, v.volume)) : 0.7, voice: typeof v.voice === 'number' ? Math.min(1, Math.max(0, v.voice)) : 1, operator: typeof v.operator === 'number' ? Math.min(1, Math.max(0, v.operator)) : 1 };
  } catch {
    return { volume: 0.7, voice: 1, operator: 1 };
  }
}

export interface PlayOptions {
  /** Where it happens, in tiles. Sounds of positional tags fade with distance from the view and pan left/right. */
  x?: number;
  y?: number;
  /** Extra gain, 0..1. */
  volume?: number;
  /** Loop whatever is chosen, whatever the manifest says. */
  loop?: boolean;
  /** Fade in over this long. */
  fadeInMs?: number;
  /** Where in the sound's volume range to play it, 0 (its min) to 1 (its max), instead of a random level. Adjustable later with `SoundHandle.setLevel`. */
  level?: number;
  /** Called once when it has stopped, for any reason. */
  onEnd?: () => void;
  /** A mission's recorded line: it takes the operator's volume, and is never held back. */
  speech?: boolean;
  /** Stereo position, -1 (left) to 1 (right), for a sound with no place on the map. */
  pan?: number;
  /** Low-pass cutoff in Hz, to sound far off. */
  muffle?: number;
}

/** A looping sound that can be stopped. */
export interface SoundHandle {
  /** Moves the sound to `level` 0..1 of its volume range (see `PlayOptions.level`), easing there. */
  setLevel(level: number): void;
  /** Stops it, fading out over `fadeMs` if given. */
  stop(fadeMs?: number): void;
  /** Seconds the clip takes to play through once. */
  readonly duration: number;
  /** Set once it has stopped for any reason. */
  readonly ended: boolean;
}

/** How far effects are turned down under a mission's voice, and how quickly they go down and come back (time constants, seconds). */
const EFFECTS_DUCK_LEVEL = 0.3;
const EFFECTS_DUCK_S = 0.08;
const EFFECTS_RISE_S = 0.35;
/** The fade of a unit's voice cut short by a mission's line. */
const TALK_FADE_MS = 60;

/** Where the view is, in tiles: centre and how far away things can still be heard. */
interface Listener {
  x: number;
  y: number;
  radius: number;
}

/**
 * Sound effects, chosen by event tag from the server's sound manifest (see SOUND_EVENTS.md).
 * Everything is resolved when the manifest loads, so play() is a map lookup, a random index and
 * a buffer source. It does nothing at all until the manifest arrives, for tags without sounds,
 * and while the browser has not yet allowed audio.
 */
export class SoundPlayer {
  private bank: SoundBank | undefined;
  private ctx: AudioContext | undefined;
  /** Decodes before the page has been clicked, when there may be no `ctx` yet. */
  private early: OfflineAudioContext | undefined;
  private master: GainNode | undefined;
  private readonly saved = loadSaved();
  /** Everything but a mission's recorded lines goes through here on its way to `master`, to be turned down under them. */
  private effects: GainNode | undefined;
  private ducked = false;
  /** The unit and operator voices now sounding, to be cut short when a mission's line begins. */
  private readonly talking = new Set<SoundHandle>();
  private muted = false;
  /** The recorded line being said, if any: other voices are dropped while it sounds. */
  private line: SoundHandle | undefined;
  private listener: Listener = { x: 0, y: 0, radius: 40 };
  /**
   * Dev tools: told of every tag asked for (and whether it has no sound), whether or not anything can be heard, and then
   * whether it was played or dropped by a limit. While set, world tags with no sound are limited as if they had one.
   */
  trace?: (tag: string, outcome: SoundOutcome, silent: boolean) => void;
  /** Voice limits across the world tags. */
  private readonly budget = new SoundBudget();
  /** Dev tools: the pretend voices of world tags with no sound, kept apart so they never crowd out a real one. */
  private pretended: { budget: SoundBudget; live: { end: number; pool: Pool; slot: Slot }[] } | undefined;

  /** Whether there is anything to play for this tag. */
  has(tag: string): boolean {
    return !!this.bank?.pool(tag).sounds.length;
  }

  /** Whether something at this tile is within hearing of the view. */
  near(x: number, y: number): boolean {
    return Math.hypot(x - this.listener.x, y - this.listener.y) < this.listener.radius;
  }
  private apiBase = '';
  /** Fetched but not yet decoded files, then decoded ones. */
  private readonly raw = new Map<string, Promise<ArrayBuffer | undefined>>();
  private readonly decoded = new Map<string, AudioBuffer | Promise<AudioBuffer | undefined> | null>();
  /** Looping beds by layer (e.g. 'bed', 'combat'): the tag wanted and the sound currently carrying it. */
  private readonly layers = new Map<string, { tag: string; handle?: SoundHandle; level?: number }>();
  private ambientTimer: number | undefined;
  /** Told how many bytes of sound files just arrived (for a download rate meter). */
  private onBytes: ((bytes: number) => void) | undefined;

  /** Resolves once the manifest is in, or has failed to load. */
  private readonly listed: Promise<void>;
  private onListed!: () => void;

  constructor() {
    this.listed = new Promise((done) => (this.onListed = done));
    // Capture phase on the window, so nothing in the page can swallow the gesture that unlocks audio.
    // (There is no window in tests that only import something which plays sounds.)
    if (typeof window !== 'undefined') for (const type of ['pointerdown', 'mousedown', 'touchend', 'keydown', 'click']) window.addEventListener(type, this.onGesture, true);
  }

  /**
   * Fetches the manifest, then fetches and decodes the files of `groups` (tags or the starts of tags, see
   * `soundGroups.ts`), so they can play at once; any other sound is fetched when first asked for. Resolves when they are
   * all ready (or have failed). Safe to call once; a missing server just means no effects.
   */
  async load(apiBase: string, groups: readonly string[], onProgress?: (done: number, total: number) => void, onBytes?: (bytes: number) => void): Promise<void> {
    this.apiBase = apiBase;
    this.onBytes = onBytes;
    for (let attempt = 0; attempt < 4 && !this.bank; attempt++) {
      try {
        const res = await fetch(`${apiBase}/sound`);
        if (!res.ok) break;
        const manifest = (await res.json()) as SoundManifest;
        const bank = new SoundBank({ sounds: manifest.sounds ?? [], tags: manifest.tags ?? [] });
        for (const w of bank.warnings) console.warn(w);
        this.bank = bank;
        if (this.layers.size) this.syncAmbient();
      } catch {
        await new Promise((done) => setTimeout(done, 3000));
      }
    }
    this.onListed();
    // Each file is reported as it becomes ready, so a loading screen can show real progress.
    const pending = [...this.filesOf(groups)].map((file) => this.ready(file));
    let done = 0;
    onProgress?.(0, pending.length);
    await Promise.all(pending.map((p) => p.then(() => onProgress?.(++done, pending.length))));
  }

  /**
   * Downloads the sounds of `groups` into the browser's cache for a later page: a few at a time, in order, at low
   * priority, keeping and decoding nothing.
   */
  async prefetch(groups: readonly string[]): Promise<void> {
    await this.listed;
    const files = this.filesOf(groups).values();
    const next = async (): Promise<void> => {
      for (const file of files) {
        if (this.raw.has(file)) continue;
        // The body has to be read for the browser to cache it.
        await fetch(this.url(file), { priority: 'low' }).then((res) => res.arrayBuffer()).catch(() => undefined);
      }
    };
    await Promise.all(Array.from({ length: QUIET_AT_ONCE }, next));
  }

  /** Every event tag the loaded manifest knows, sorted (empty until it loads); for editors' autocompletion. */
  tags(): string[] {
    return this.bank ? this.bank.tags().sort() : [];
  }

  get volume(): number {
    return this.saved.volume;
  }

  /** The unit voices' own volume (their `voice.*` tags), a share of the effects volume. */
  get voiceVolume(): number {
    return this.saved.voice;
  }

  setVoiceVolume(volume: number): void {
    this.saved.voice = Math.min(1, Math.max(0, volume));
    this.persist();
  }

  /** The operator's announcements' own volume, a share of the effects volume. */
  get operatorVolume(): number {
    return this.saved.operator;
  }

  setOperatorVolume(volume: number): void {
    this.saved.operator = Math.min(1, Math.max(0, volume));
    this.persist();
  }

  private persist(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.saved));
    } catch {
      // Not persisted; fine.
    }
  }

  setVolume(volume: number): void {
    this.saved.volume = Math.min(1, Math.max(0, volume));
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.saved));
    } catch {
      // Not persisted; fine.
    }
    this.applyGain();
  }

  /** Follows the music mute button. */
  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyGain();
  }

  /** Where the camera looks: sounds beyond `radius` tiles are not played. Call whenever the view changes. */
  setListener(x: number, y: number, radius: number): void {
    this.listener.x = x;
    this.listener.y = y;
    this.listener.radius = Math.max(1, radius);
  }

  /** Plays a mission's recorded line; until it ends or is stopped, unit and operator voices are held back. */
  speak(tag: string, onEnd?: () => void): SoundHandle | undefined {
    const handle = this.play(tag, { speech: true, onEnd });
    if (handle) this.line = handle;
    return handle;
  }

  /**
   * While a mission's line is on (from its words appearing until a second after its voice): the effects are turned
   * down, and nobody else talks. A unit that had just begun to (the answer to the click that set the line off) stops.
   */
  duck(on: boolean): void {
    if (on === this.ducked) return;
    this.ducked = on;
    if (on) {
      for (const h of this.talking) h.stop(TALK_FADE_MS);
      this.talking.clear();
    }
    const gain = this.effects?.gain;
    if (!gain || !this.ctx) return;
    const now = this.ctx.currentTime;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(on ? EFFECTS_DUCK_LEVEL : 1, now, on ? EFFECTS_DUCK_S : EFFECTS_RISE_S);
  }

  /** Whether a mission's recorded line would be heard now: there is one, and sound is allowed and turned up. */
  canSpeak(tag: string): boolean {
    return !!this.bank?.pool(tag).sounds.length && this.ctx?.state === 'running' && !this.muted && this.saved.volume > 0 && this.saved.operator > 0;
  }

  /** Fetches and decodes the sounds of these tags, even before the page's first click, so they can play at once. Resolves when done. */
  async prepare(tags: readonly string[]): Promise<void> {
    await this.listed;
    await Promise.all([...this.filesOf(tags)].map((file) => this.ready(file)));
  }

  /** Loading for a recorded line that is not ready to play; undefined when there is nothing to wait for. */
  loadLine(tag: string): Promise<void> | undefined {
    const ready = this.bank?.pool(tag).sounds.every((s) => this.decoded.get(s.file) instanceof AudioBuffer || this.decoded.get(s.file) === null);
    return ready ? undefined : this.prepare([tag]);
  }

  /** Plays one of the sounds for `tag`, if there are any. Returns a handle for looping sounds. */
  play(tag: string, options?: PlayOptions): SoundHandle | undefined {
    const bank = this.bank;
    if (this.trace) {
      const silent = !bank?.pool(tag).sounds.length;
      this.trace(tag, 'asked', silent);
      if (bank && silent) {
        this.pretend(tag, bank.pool(tag), options);
        return undefined;
      }
    }
    const ctx = this.ctx;
    if (!bank || !ctx || !this.master) return undefined;
    const pool = bank.pool(tag);
    if (pool.sounds.length === 0 || this.muted || this.saved.volume <= 0) return undefined;
    if (ctx.state !== 'running') {
      void ctx.resume().catch(() => undefined);
      return undefined;
    }
    const now = performance.now();
    if (now - pool.lastPlayed < pool.cooldownMs) {
      this.trace?.(tag, 'cooldown', false);
      return undefined;
    }
    if (pool.maxVoices > 0 && pool.voices >= pool.maxVoices) {
      this.trace?.(tag, 'voices', false);
      return undefined;
    }

    let gain = options?.volume ?? 1;
    let pan = options?.pan ?? 0;
    let cutoff = options?.muffle ?? 0;
    if (pool.positional && options?.x !== undefined && options.y !== undefined) {
      const heard = spatialise(options.x - this.listener.x, options.y - this.listener.y, this.listener.radius);
      if (!heard) return undefined;
      gain *= heard.gain;
      pan = heard.pan;
      cutoff = heard.cutoff;
    }

    const sound = pick(pool);
    if (!sound) return undefined;
    const kind = clipKind(sound.file);
    const talk = !options?.speech && heldBack(tag, sound.file);
    if (talk && (this.ducked || (this.line && !this.line.ended))) return undefined;
    // Background chatter is unit talk: it follows the unit voice volume.
    if (kind === 'chatter') {
      if (this.saved.voice <= 0) return undefined;
      gain *= this.saved.voice;
    }
    // Spoken lines (the generated `voice/` clips) have their own volumes: the unit voices (played on `voice.*` tags)
    // and the operator's announcements (the same clips on the alert, building and match tags).
    if (options?.speech) {
      if (this.saved.operator <= 0) return undefined;
      gain *= this.saved.operator;
    } else if (kind === 'voice') {
      const level = tag.startsWith('voice.') ? this.saved.voice : this.saved.operator;
      if (level <= 0) return undefined;
      gain *= level;
    }
    const buffer = this.buffer(sound);
    if (!buffer) return undefined; // still loading: skipped this once
    // Loops and anything spoken (mission lines, unit and operator voices) are never limited or delayed.
    const slot = options?.speech || kind === 'voice' || (options?.loop ?? sound.loop) ? undefined : slotOf(tag);
    if (slot && !this.budget.admits(slot)) {
      this.trace?.(tag, 'budget', false);
      return undefined;
    }
    pool.lastPlayed = now;
    const out = options?.speech ? this.master : this.effects!;
    const handle = this.start(ctx, out, pool, sound, buffer, gain, options?.level === undefined ? rollVolume(sound.volume) : volumeAt(sound.volume, options.level), pan, cutoff, slot, options);
    this.trace?.(tag, 'played', false);
    if (talk) {
      for (const h of this.talking) if (h.ended) this.talking.delete(h);
      this.talking.add(handle);
    }
    return handle;
  }

  /** Dev tools: the world voices sounding in each group, real and pretend, against the group's cap. */
  worldVoices(): { name: string; real: number; pretend: number; cap: number }[] {
    this.expirePretend(performance.now());
    return GROUP_NAMES.map((name, i) => ({ name, real: this.budget.count(i), pretend: this.pretended?.budget.count(i) ?? 0, cap: GROUP_CAPS[i] }));
  }

  /** The same limits as `play`, for a world tag with no sound: no audio nodes, just a voice held for a while. */
  private pretend(tag: string, pool: Pool, options?: PlayOptions): void {
    const slot = options?.loop || options?.speech ? undefined : slotOf(tag);
    if (!slot) return;
    if (pool.positional && options?.x !== undefined && options.y !== undefined && !spatialise(options.x - this.listener.x, options.y - this.listener.y, this.listener.radius)) return;
    const now = performance.now();
    this.expirePretend(now);
    const shadow = (this.pretended ??= { budget: new SoundBudget(), live: [] });
    if (now - pool.lastPlayed < pool.cooldownMs) this.trace?.(tag, 'cooldown', true);
    else if (pool.maxVoices > 0 && pool.voices >= pool.maxVoices) this.trace?.(tag, 'voices', true);
    else if (!shadow.budget.admits(slot, this.budget)) this.trace?.(tag, 'budget', true);
    else {
      pool.lastPlayed = now;
      pool.voices++;
      shadow.budget.take(slot);
      shadow.live.push({ end: now + PRETEND_MS, pool, slot });
      this.trace?.(tag, 'played', true);
    }
  }

  private expirePretend(now: number): void {
    const shadow = this.pretended;
    if (!shadow) return;
    // All last as long as each other, so the oldest is first.
    while (shadow.live.length && shadow.live[0].end <= now) {
      const { pool, slot } = shadow.live.shift()!;
      pool.voices--;
      shadow.budget.release(slot);
    }
  }

  /** Moves the looping bed on `layer` to `level` 0..1 of its volume range (quiet at 0, loudest at 1); a bed that starts later starts there. */
  setAmbientLevel(layer: string, level: number): void {
    const have = this.layers.get(layer);
    if (!have || have.level === level) return;
    have.level = level;
    if (have.handle && !have.handle.ended) have.handle.setLevel(level);
  }

  /**
   * Keeps a looping background sound going on `layer` (undefined = none). Starts when audio is
   * allowed and the file is ready, and fades between tags.
   */
  setAmbient(layer: string, tag: string | undefined): void {
    const have = this.layers.get(layer);
    if (have?.tag === tag) return;
    have?.handle?.stop(1500);
    if (tag) this.layers.set(layer, { tag });
    else this.layers.delete(layer);
    this.syncAmbient();
  }

  private syncAmbient(): void {
    let waiting = false;
    for (const layer of this.layers.values()) {
      if (layer.handle && !layer.handle.ended) continue;
      layer.handle = this.play(layer.tag, { loop: true, fadeInMs: 1500, level: layer.level });
      if (!layer.handle && this.bank?.pool(layer.tag).sounds.length) waiting = true; // has sounds, just not ready yet
    }
    if (waiting && this.ambientTimer === undefined) this.ambientTimer = window.setInterval(() => this.syncAmbient(), 1000);
    else if (!waiting && this.ambientTimer !== undefined) {
      window.clearInterval(this.ambientTimer);
      this.ambientTimer = undefined;
    }
  }

  private start(
    ctx: AudioContext,
    out: AudioNode,
    pool: Pool,
    sound: SoundFileInfo,
    buffer: AudioBuffer,
    base: number,
    rolled: number,
    pan: number,
    cutoff: number,
    slot: Slot | undefined,
    options?: PlayOptions,
  ): SoundHandle {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = options?.loop ?? sound.loop;
    if (sound.pitchVariance > 0) source.playbackRate.value = 1 + (Math.random() * 2 - 1) * sound.pitchVariance;
    const level = ctx.createGain();
    const gain = base * rolled;
    if (options?.fadeInMs) {
      level.gain.value = 0;
      level.gain.linearRampToValueAtTime(gain, ctx.currentTime + options.fadeInMs / 1000);
    } else {
      level.gain.value = gain;
    }
    source.connect(level);
    let tail: AudioNode = level;
    let muffle: BiquadFilterNode | undefined;
    if (cutoff > 0) {
      muffle = ctx.createBiquadFilter();
      muffle.type = 'lowpass';
      muffle.frequency.value = cutoff;
      level.connect(muffle);
      tail = muffle;
    }
    let panner: StereoPannerNode | undefined;
    if (pan !== 0) {
      panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      tail.connect(panner);
      tail = panner;
    }
    tail.connect(out);
    pool.voices++;
    if (slot) this.budget.take(slot);
    let ended = false;
    const finish = () => {
      if (ended) return;
      ended = true;
      pool.voices--;
      if (slot) this.budget.release(slot);
      source.disconnect();
      level.disconnect();
      muffle?.disconnect();
      panner?.disconnect();
      options?.onEnd?.();
    };
    source.onended = finish;
    const startAt = slot ? ctx.currentTime + Math.random() * SPREAD_S : 0;
    source.start(startAt);
    const handle = {
      duration: buffer.duration / source.playbackRate.value,
      get ended() {
        return ended;
      },
      setLevel: (to: number) => {
        if (ended) return;
        level.gain.cancelScheduledValues(ctx.currentTime);
        level.gain.setValueAtTime(level.gain.value, ctx.currentTime);
        level.gain.linearRampToValueAtTime(base * volumeAt(sound.volume, to), ctx.currentTime + LEVEL_EASE_S);
      },
      stop: (fadeMs = 0) => {
        if (ended) return;
        if (this.line === handle) this.line = undefined; // stopped: other voices may talk during the fade
        // Not begun yet: there is nothing to fade, and it is over now (no waiting on `onended`).
        if (startAt > ctx.currentTime) {
          source.stop();
          finish();
        } else if (fadeMs > 0) {
          level.gain.cancelScheduledValues(ctx.currentTime);
          level.gain.setValueAtTime(level.gain.value, ctx.currentTime);
          level.gain.linearRampToValueAtTime(0, ctx.currentTime + fadeMs / 1000);
          source.stop(ctx.currentTime + fadeMs / 1000);
        } else {
          source.stop();
        }
      },
    };
    return handle;
  }

  // --- loading ----------------------------------------------------------------------

  /** The files of every tag that is, or starts with, one of `groups`, in that order. */
  private filesOf(groups: readonly string[]): Set<string> {
    const files = new Set<string>();
    const bank = this.bank;
    if (!bank) return files;
    const known = bank.tags();
    for (const group of groups) {
      const tags = known.filter((t) => t === group || t.startsWith(`${group}.`));
      // A tag nobody listed plays its parent's sounds.
      for (const tag of tags.length ? tags : [group]) for (const s of bank.pool(tag).sounds) files.add(s.file);
    }
    return files;
  }

  private url(file: string): string {
    // Each folder is its own URL segment: some proxies mangle an encoded slash.
    return `${this.apiBase}/sound/${file.split('/').map(encodeURIComponent).join('/')}${ASSET_QUERY}`;
  }

  /** Fetches and decodes a file, even before the page's first click. */
  private ready(file: string): Promise<unknown> {
    if (!this.decoded.has(file)) this.decode(file, this.ctx ?? (this.early ??= new OfflineAudioContext(1, 1, 48_000)));
    return Promise.resolve(this.decoded.get(file));
  }

  private fetchRaw(file: string): Promise<ArrayBuffer | undefined> {
    let raw = this.raw.get(file);
    if (!raw) {
      raw = fetch(this.url(file)).then(
        (res) => (res.ok ? this.readBody(res) : undefined),
        () => undefined,
      );
      this.raw.set(file, raw);
    }
    return raw;
  }

  /** The response's bytes, reported to `onBytes` as they arrive; undefined if the download breaks off. */
  private async readBody(res: Response): Promise<ArrayBuffer | undefined> {
    try {
      if (!res.body) {
        const all = await res.arrayBuffer();
        this.onBytes?.(all.byteLength);
        return all;
      }
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let length = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        length += value.length;
        this.onBytes?.(value.length);
      }
      const out = new Uint8Array(length);
      let at = 0;
      for (const c of chunks) (out.set(c, at), (at += c.length));
      return out.buffer;
    } catch {
      return undefined;
    }
  }

  /** The decoded file, or undefined if it is not ready yet (decoding is started). */
  private buffer(sound: SoundFileInfo): AudioBuffer | undefined {
    const have = this.decoded.get(sound.file);
    if (have instanceof AudioBuffer) return have;
    if (have === undefined) this.decode(sound.file);
    return undefined;
  }

  private decode(file: string, ctx: BaseAudioContext | undefined = this.ctx): void {
    if (!ctx) return;
    const done = this.fetchRaw(file)
      .then((data) => (data ? ctx.decodeAudioData(data.slice(0)) : undefined))
      .then(
        (buffer) => {
          this.decoded.set(file, buffer ?? null);
          return buffer;
        },
        () => {
          this.decoded.set(file, null); // a bad file: never tried again
          return undefined;
        },
      );
    this.decoded.set(file, done);
  }

  // --- browser audio unlock ---------------------------------------------------------

  /** Browsers only allow audio after the page has been clicked or typed into. */
  private readonly onGesture = (): void => {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
      } catch {
        return;
      }
      this.master = this.ctx.createGain();
      this.effects = this.ctx.createGain();
      this.effects.gain.value = this.ducked ? EFFECTS_DUCK_LEVEL : 1;
      this.effects.connect(this.master);
      // A fixed limiter after the volume control, so a big fight (many overlapping explosions and shots)
      // is squashed instead of clipping. One native node, run by the audio thread: no per-play cost.
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -14;
      limiter.knee.value = 10;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.2;
      this.master.connect(limiter);
      limiter.connect(this.ctx.destination);
      this.applyGain();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
    if (this.layers.size) this.syncAmbient();
  };

  private applyGain(): void {
    if (this.master) this.master.gain.value = this.muted ? 0 : this.saved.volume;
  }
}

/** The one sound player: UI code anywhere can call playSound() without any wiring. */
export const sound = new SoundPlayer();

/** Plays an effect by event tag; does nothing if there is no sound for it. */
export function playSound(tag: string, options?: PlayOptions): SoundHandle | undefined {
  return sound.play(tag, options);
}
