import {
  BlueprintError,
  classifyDesigns,
  FlowError,
  compileUnitProgram,
  defaultDesigns,
  loadDesignsInto,
  MAX_CLASSES_PER_PLAYER,
  resolveDesigns,
  type DesignEntry,
} from '@wst/engine';
import { Application } from 'pixi.js';
import { renderClassImage } from './artstudio';
import { pictureUrl } from './gfx/picture';
import type { Designer } from './designer';
import { DesignStore } from './designs';
import { LIBRARY_STORE, readStoreFile } from './designStores';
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

  constructor() {
    this.state.myId = ME;
    this.apply(this.saved() ?? defaultDesigns());
  }

  /** The designs saved in this browser; classes whose defaults changed since keep the player's version. */
  private saved(): DesignEntry[] | undefined {
    const file = readStoreFile(LIBRARY_STORE);
    return file && resolveDesigns(classifyDesigns(file), () => true);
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
      this.save();
      this.designer?.reloadAll();
      this.files.onLoaded({ t: 'designsLoaded', reason: msg.reason, defined: report.defined, updated: report.updated, retired: report.retired, errors: report.errors });
    },
    notify: (text, ok) => this.designer?.showResult(text, ok),
  }, LIBRARY_STORE, { wholeStore: true });

  /** Saves the library: this designer holds all of it, so being here says nothing about the deck. */
  private save(): void {
    this.files.saveNow();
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
        designFiles: { download: () => this.files.download(), upload: (file) => void this.files.upload(file), reset: () => void this.files.reset(), deck: () => void import('./designStoresUi').then((m) => m.openDeckPanel()) },
        preview: (parts, pxPerTile, rival, fit) => renderClassImage(studio.renderer, parts, ownerColour(rival ? ME + 1 : ME), fit ? (w, h) => fit / Math.max(w, h, 1) : () => pxPerTile / 32),
        iconFor: (blueprint, size = 36) => {
          const bp = this.state.blueprints.get(blueprint)!;
          const icon = pictureUrl(bp.parts, ownerColour(ME), { fit: size });
          return icon !== undefined ? Promise.resolve(icon) : renderClassImage(studio.renderer, bp.parts, ownerColour(ME), (w, h) => size / Math.max(w, h));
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
