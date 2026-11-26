import {
  BlueprintError,
  FlowError,
  compileUnitProgram,
  defaultDesigns,
  loadDesignsInto,
  MAX_CLASSES_PER_PLAYER,
  type DesignEntry,
} from '@wst/engine';
import { Application } from 'pixi.js';
import { renderClassImage } from './artstudio';
import type { Designer } from './designer';
import { DesignStore, readLibrary, snapshotDesigns, writeLibrary } from './designs';
import { Library } from './designStores';
import { ownerColour } from './renderer';
import { ClientState } from './state';

/** The player's id in the offline designer; a rival's colour is the next one along. */
const ME = 1;

/**
 * The class designer without a match: the player's saved designs (the same ones
 * a match restores when they join) are loaded into a local class registry, and
 * every change is checked here and saved straight back. Used from the main menu.
 */
export class LocalDesigns {
  readonly state = new ClientState();
  private designer: Designer | undefined;

  /**
   * The whole library, with each design's deck flag. Every design is a class here, in the deck or
   * not; the flags are moved by `setDeck` (the deck screen) and saved with the designs.
   */
  readonly library: Library;

  constructor() {
    this.state.myId = ME;
    // Classes whose defaults changed since keep the player's version.
    this.library = readLibrary() ?? Library.fromEntries(defaultDesigns());
    this.apply(this.library.list());
  }

  private apply(entries: readonly DesignEntry[]): void {
    for (const e of entries) {
      try {
        const bp = this.state.blueprints.define(ME, e.name, e.parts);
        bp.retired = e.retired === true;
        if (e.program) {
          this.state.blueprints.setProgram(bp.id, compileUnitProgram(e.program));
          this.state.programs.set(bp.id, e.program);
        }
      } catch (err) {
        if (!(err instanceof BlueprintError || err instanceof FlowError)) throw err;
      }
    }
  }

  /**
   * Download / upload / reset, shared with the in-game menu. Its "send to the server" is applied
   * right here, with the same rules the server uses, and the result is reported back to it.
   */
  private readonly files = new DesignStore(this.state, {
    library: () => this.library,
    send: (msg) => {
      if (msg.t !== 'loadDesigns') return;
      const report = loadDesignsInto(
        {
          blueprints: this.state.blueprints,
          setProgram: (id, source) => {
            this.state.blueprints.setProgram(id, compileUnitProgram(source));
            this.state.programs.set(id, source);
          },
        },
        ME,
        msg.classes,
        MAX_CLASSES_PER_PLAYER,
        msg.merge === true,
      );
      this.save(msg.classes);
      this.designer?.reloadAll();
      this.files.onLoaded({ t: 'designsLoaded', reason: msg.reason, defined: report.defined, updated: report.updated, retired: report.retired, errors: report.errors });
    },
    notify: (text, ok) => this.designer?.showResult(text, ok),
  });

  /** Saves the whole library; `flags` (an upload) can carry deck flags to apply. */
  private save(flags?: readonly DesignEntry[]): void {
    this.library.syncFrom(snapshotDesigns(this.state).classes);
    if (flags) this.library.applyFlags(flags);
    writeLibrary(this.library);
  }

  /** True if the design is in the deck (taken into multiplayer and skirmish matches). */
  isInDeck(name: string): boolean {
    return this.library.get(name)?.deck ?? true;
  }

  /** Moves designs in or out of the deck and saves the library. A design out of the deck is kept, not retired. */
  setDeck(names: readonly string[], on: boolean): void {
    for (const n of names) this.library.setDeck(n, on);
    writeLibrary(this.library);
  }

  /** Called when the designer is closed, whether by its own controls or by `close()`. */
  onClose?: () => void;

  close(): void {
    this.designer?.toggle(false);
  }

  /** Opens the designer over the whole page; closing it just hides it again. */
  async open(): Promise<void> {
    if (!this.designer) {
      const [{ Designer }, studio] = await Promise.all([import('./designer'), this.studio()]);
      const host = document.createElement('div');
      host.id = 'lobby-designer';
      document.body.appendChild(host);
      this.designer = new Designer(host, this.state, {
        defineClass: (name, parts) => {
          try {
            this.state.blueprints.define(ME, name, parts);
          } catch (err) {
            if (!(err instanceof BlueprintError)) throw err;
            this.designer?.showResult(err.message, false);
            return;
          }
          this.designer?.updateClasses();
          this.save();
        },
        uploadProgram: (blueprint, source) => {
          try {
            this.state.blueprints.setProgram(blueprint, compileUnitProgram(source));
          } catch (err) {
            if (!(err instanceof FlowError || err instanceof BlueprintError)) throw err;
            this.designer?.showResult(err.message, false);
            return;
          }
          this.state.programs.set(blueprint, source);
          this.designer?.setSource(blueprint, source);
          this.designer?.showResult('Program saved.', true);
          this.save();
        },
        retireClass: (blueprint, retired) => {
          const bp = this.state.blueprints.get(blueprint);
          if (!bp) return;
          bp.retired = retired;
          this.designer?.updateClasses();
          this.save();
        },
        deck: { inDeck: (name) => this.isInDeck(name), setDeck: (names, on) => this.setDeck(names, on) },
        designFiles: { download: () => this.files.download(), upload: (file) => void this.files.upload(file), reset: () => void this.files.reset() },
        preview: (parts, pxPerTile, rival, fit) => renderClassImage(studio.renderer, parts, ownerColour(rival ? ME + 1 : ME), fit ? (w, h) => fit / Math.max(w, h, 1) : () => pxPerTile / 32),
        iconFor: (blueprint) => {
          const bp = this.state.blueprints.get(blueprint)!;
          return renderClassImage(studio.renderer, bp.parts, ownerColour(ME), (w, h) => 36 / Math.max(w, h));
        },
      });
    }
    this.designer.onClose = () => this.onClose?.();
    this.designer.toggle(true);
  }

  private studioApp: Application | undefined;

  /** An off-screen Pixi renderer, only used to draw class art for previews and icons. */
  private async studio(): Promise<Application> {
    if (!this.studioApp) {
      const app = new Application();
      await app.init({ width: 8, height: 8, background: '#0e1116', antialias: true });
      this.studioApp = app;
    }
    return this.studioApp;
  }
}
