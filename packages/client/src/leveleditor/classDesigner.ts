import { BlueprintError, compileUnitProgram, FlowError } from '@wst/engine';
import type { Designer } from '../designer';
import { ClientState } from '../state';
import type { DesignCopy } from './levelRules';

/**
 * The game's own Designer, opened on the level's classes (EDITOR_PLAN.md, M3b). A local `ClientState` holds a copy of the level's
 * classes as if the player owned them all; whatever the author defines, reprograms or retires there is handed back through
 * `onChange` as the new set of designs, which the editor merges into the document (`mergeDesigns`), so the whole session is one
 * undo step per change. "Retire class" here takes the class out of the level. Nothing is sent to a server.
 */

/** The owner every class has in this local copy. */
const ME = 1;

export interface ClassDesignerHost {
  /** Art for a class, as the editor's palette draws it. */
  previewImage(parts: readonly string[], pxPerTile: number, owner: number, fit?: number): Promise<string>;
  /** The level's classes changed in the Designer: the designs that are now in the level. */
  onChange(designs: DesignCopy[]): void;
}

export class ClassDesigner {
  private readonly state = new ClientState();
  private designer: Designer | undefined;
  private host: ClassDesignerHost | undefined;
  /** Closing the Designer (its own controls, or `close()`). */
  onClose?: () => void;

  constructor() {
    this.state.myId = ME;
  }

  /** The designs now in the local copy: what is not retired, in the order they were defined. */
  designs(): DesignCopy[] {
    return this.state.blueprints
      .ownedBy(ME)
      .filter((b) => !b.retired)
      .map((b) => ({ name: b.name, parts: b.parts, program: this.state.programs.get(b.id) ?? '' }));
  }

  /** Brings the local copy in line with the document's classes, keeping what is already the same so no ids pile up. */
  private load(designs: readonly DesignCopy[]): void {
    const live = this.state.blueprints.ownedBy(ME).filter((b) => !b.retired);
    const keep = new Set<number>();
    for (const d of designs) {
      const same = live.find((b) => b.name === d.name && b.parts.length === d.parts.length && b.parts.every((p, i) => p === d.parts[i]));
      if (same) {
        keep.add(same.id);
        this.setSource(same.id, d.program);
        continue;
      }
      try {
        const bp = this.state.blueprints.define(ME, d.name, d.parts);
        keep.add(bp.id);
        this.setSource(bp.id, d.program);
      } catch (err) {
        if (!(err instanceof BlueprintError)) throw err; // a class the engine cannot build is left out; the editor's Problems list names it
      }
    }
    for (const b of live) if (!keep.has(b.id)) b.retired = true;
  }

  private setSource(id: number, source: string): void {
    if (!source.trim()) {
      this.state.programs.delete(id);
      return;
    }
    try {
      this.state.blueprints.setProgram(id, compileUnitProgram(source));
      this.state.programs.set(id, source);
    } catch (err) {
      if (!(err instanceof FlowError || err instanceof BlueprintError)) throw err; // a program that does not compile is shown empty
    }
  }

  private changed(): void {
    this.host?.onChange(this.designs());
  }

  /** Opens the Designer over the editor, showing `designs`. `focus` selects one class; without it the Designer opens on its class list. */
  async open(designs: readonly DesignCopy[], host: ClassDesignerHost, focus?: string): Promise<void> {
    this.host = host;
    this.load(designs);
    if (!this.designer) {
      const { Designer } = await import('../designer');
      const root = document.createElement('div');
      root.id = 'level-class-designer';
      document.body.appendChild(root);
      this.designer = new Designer(root, this.state, {
        defineClass: (name, parts) => {
          try {
            this.state.blueprints.define(ME, name, parts);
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
          this.designer?.showResult('Program saved in the level.', true);
          this.changed();
        },
        retireClass: (blueprint, retired) => {
          const bp = this.state.blueprints.get(blueprint);
          if (!bp) return;
          bp.retired = retired;
          this.designer?.updateClasses();
          this.designer?.showResult(retired ? `${bp.name} is out of the level (and what the level placed of it).` : `${bp.name} is back in the level.`, true);
          this.changed();
        },
        preview: (parts, pxPerTile, rival, fit) => this.host!.previewImage(parts, pxPerTile, rival ? ME + 1 : ME, fit),
        iconFor: (blueprint, size = 36) => this.host!.previewImage(this.state.blueprints.get(blueprint)!.parts, 0, ME, size),
      });
    }
    this.designer.onClose = () => this.onClose?.();
    this.designer.reloadAll();
    this.designer.toggle(true);
    const bp = focus ? this.state.blueprints.ownedBy(ME).find((b) => !b.retired && b.name === focus) : undefined;
    if (bp) this.designer.select(bp.id);
  }

  close(): void {
    this.designer?.toggle(false);
  }
}
