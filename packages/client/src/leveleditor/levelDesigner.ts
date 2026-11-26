import { BlueprintError, compileUnitProgram, FlowError, type Blueprint, type LevelClass } from '@wst/engine';
import type { Application } from 'pixi.js';
import { renderClassImage } from '../artstudio';
import type { Designer } from '../designer/Designer';
import { ownerColour } from '../renderer';
import { ClientState } from '../state';
import { classNameError, type ClassEntry } from './rules';

/** The player's id inside the editor's own designer: the classes there are plain ones, so every control works. */
const ME = 1;

/** What the level editor gives the designer and takes back from it. */
export interface LevelDesignerHost {
  /** The level's classes now. */
  classes(): readonly LevelClass[];
  /** The classes the designer holds changed (one call per user action); the editor writes them into the document. */
  commit(entries: ClassEntry[]): void;
  notice(text: string): void;
  /** Called when the designer closes. */
  closed(): void;
}

/** The names of the level's classes with the parts they were last shown with, so a change is told from no change. */
const keyOf = (e: readonly ClassEntry[]): string => JSON.stringify(e.map((c) => [c.name, c.parts, c.program]));

/**
 * The existing class designer driven on the level's own classes, the way `localdesigns.ts` drives it on the player's saved ones:
 * a private `ClientState` holds the classes as ordinary, unlocked ones, the designer's actions define and retire them there, and
 * after each user action what the designer holds is handed to the editor as the level's classes (one undo step). Opening it
 * again brings the state in line with the document (an undo may have changed it).
 */
export class LevelDesigner {
  private readonly state = new ClientState();
  private designer: Designer | undefined;
  private studioApp: Application | undefined;
  private hostEl: HTMLElement | undefined;
  private last = '';
  private pending = false;

  constructor(private readonly host: LevelDesignerHost) {
    this.state.myId = ME;
  }

  /** The classes the designer holds that are not retired, as entries. */
  entries(): ClassEntry[] {
    return this.state.blueprints
      .ownedBy(ME)
      .filter((b) => !b.retired)
      .map((b) => ({ name: b.name, parts: b.parts, program: this.state.programs.get(b.id) ?? '' }));
  }

  /** Brings the designer's classes in line with `classes`: what matches is kept, what differs is replaced, what is gone is retired. */
  private sync(classes: readonly LevelClass[]): void {
    const live = this.state.blueprints.ownedBy(ME).filter((b) => !b.retired);
    const names = new Set(classes.map((c) => c.name));
    for (const b of live) if (!names.has(b.name)) b.retired = true;
    for (const c of classes) {
      let bp: Blueprint | undefined = live.find((b) => b.name === c.name && !b.retired);
      if (bp && bp.parts.join() !== c.parts.join()) {
        bp.retired = true;
        bp = undefined;
      }
      try {
        bp ??= this.state.blueprints.define(ME, c.name, c.parts);
        if (c.program && this.state.programs.get(bp.id) !== c.program) {
          this.state.blueprints.setProgram(bp.id, compileUnitProgram(c.program));
          this.state.programs.set(bp.id, c.program);
        } else if (!c.program) this.state.programs.delete(bp.id);
      } catch (err) {
        if (!(err instanceof BlueprintError || err instanceof FlowError)) throw err;
        this.host.notice(`${c.name}: ${err.message}`);
      }
    }
    this.last = keyOf(this.entries());
  }

  /** Hands the designer's classes to the editor, once per burst of actions (creating a class defines it and then uploads its program). */
  private changed(): void {
    if (this.pending) return;
    this.pending = true;
    queueMicrotask(() => {
      this.pending = false;
      const entries = this.entries();
      const key = keyOf(entries);
      if (key === this.last) return;
      this.last = key;
      this.host.commit(entries);
    });
  }

  /** Opens the designer over the editor; `name` opens that class, `null` starts a new design, undefined shows the class list. */
  async open(name?: string | null): Promise<void> {
    const [{ Designer }, studio] = await Promise.all([import('../designer'), this.studio()]);
    if (!this.designer) {
      const el = document.createElement('div');
      el.id = 'lobby-designer';
      el.style.zIndex = '1100'; // above the editor's own layer
      document.body.appendChild(el);
      this.hostEl = el;
      this.designer = new Designer(el, this.state, {
        defineClass: (className, parts) => {
          const bad = classNameError({ classes: [] }, className);
          if (bad) return void this.designer?.showResult(bad, false);
          // A class of the same name is replaced: parts are fixed per class, so the old one is retired.
          for (const b of this.state.blueprints.ownedBy(ME)) if (!b.retired && b.name === className) b.retired = true;
          try {
            this.state.blueprints.define(ME, className, parts);
          } catch (err) {
            if (!(err instanceof BlueprintError)) throw err;
            this.designer?.showResult(err.message, false);
            return;
          }
          this.designer?.updateClasses();
          this.changed();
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
          this.designer?.showResult('Program saved into the level.', true);
          this.changed();
        },
        retireClass: (blueprint, retired) => {
          const bp = this.state.blueprints.get(blueprint);
          if (!bp) return;
          bp.retired = retired;
          this.designer?.updateClasses();
          this.changed();
        },
        preview: (parts, pxPerTile, rival, fit) => renderClassImage(studio.renderer, parts, ownerColour(rival ? ME + 1 : ME), fit ? (w, h) => fit / Math.max(w, h, 1) : () => pxPerTile / 32),
        iconFor: (blueprint) => renderClassImage(studio.renderer, this.state.blueprints.get(blueprint)!.parts, ownerColour(ME), (w, h) => 36 / Math.max(w, h)),
      });
    }
    this.sync(this.host.classes());
    this.designer.onClose = () => this.host.closed();
    this.designer.toggle(true);
    this.designer.reloadAll();
    if (name === null) this.designer.showClass();
    else if (name !== undefined) {
      const bp = this.state.blueprints.ownedBy(ME).find((b) => !b.retired && b.name === name);
      if (bp) this.designer.showClass(bp.id);
    }
  }

  close(): void {
    this.designer?.toggle(false);
  }

  /** Removes the designer's page elements (the editor was closed). */
  dispose(): void {
    this.designer?.toggle(false);
    this.hostEl?.remove();
    this.hostEl = undefined;
    this.designer = undefined;
    this.studioApp?.destroy();
    this.studioApp = undefined;
  }

  private async studio(): Promise<Application> {
    if (!this.studioApp) {
      const { Application } = await import('pixi.js');
      const app = new Application();
      await app.init({ width: 8, height: 8, background: '#0e1116', antialias: true });
      this.studioApp = app;
    }
    return this.studioApp;
  }
}
