import { MISSION_CONSTANT_DOCS, OBJECTIVE_STATES, type LevelDoc, type ObjectiveState } from '@wst/engine';
import { createTextView, type TextView } from '../editor';
import { FlowDocument } from '../flow/FlowDocument';
import type { GraphView } from '../flow/graphView';
import type { Item } from './objects';
import { constantOf } from './renames';
import {
  addObjective,
  addTrigger,
  constantsSignature,
  duplicateObjective,
  duplicateTrigger,
  hostOf,
  joinScript,
  missionApiHtml,
  missionOf,
  moveObjective,
  moveTrigger,
  referencedItems,
  removeObjective,
  removeTrigger,
  renameObjective,
  renameTrigger,
  setObjective,
  setTriggerMeta,
  setTriggerText,
  splitScript,
  triggerEditText,
  triggerRows,
  triggerUses,
  TRIGGER_CAPS,
  TRIGGER_EVENTS,
} from './triggers';

/**
 * The Triggers tab: the level's triggers (a list on the left, the selected one's body on the right in the Text or Graph view) and its
 * objectives. Thin DOM over the tested edits in `triggers.ts`. The page is built once and kept: the list, the trigger's settings and the
 * objectives are redrawn only when their markup changes, and the text and graph views are rebuilt only when the level's names change
 * (a host's constants are fixed when its editors are made). Edits made in the views reach the document after a short pause, as one undo step.
 */

export interface TriggersCtx {
  doc(): LevelDoc;
  /** Commits `next` as one undo step. */
  commit(next: LevelDoc): void;
  notice(text: string, ok?: boolean): void;
  confirm(html: string, yes: string): Promise<boolean>;
  /** The things this tab highlights on the map changed. */
  overlayChanged(): void;
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const COMMIT_DELAY_MS = 500;
type Mode = 'text' | 'graph';

export class TriggersPanel {
  readonly root: HTMLElement;
  private readonly listEl: HTMLElement;
  private readonly metaEl: HTMLElement;
  private readonly editEl: HTMLElement;
  private readonly textEl: HTMLElement;
  private readonly graphEl: HTMLElement;
  private readonly statusEl: HTMLElement;
  private readonly objEl: HTMLElement;
  private readonly apiEl: HTMLDetailsElement;

  private selected = 0;
  private mode: Mode = 'text';
  private flow: FlowDocument | undefined;
  private text: TextView | undefined;
  private graph: GraphView | undefined;
  private sig = '';
  /** Which trigger the views hold (-1: none). */
  private loadedIndex = -1;
  /** The stored form of the document after our own last commit: a change to anything else means the views are out of date. */
  private ownTriggers = '';
  private dirty = false;
  private loading = false;
  private busy = false;
  private timer = 0;
  private hl: { text: string; items: Item[] } = { text: '', items: [] };
  private newEvent = 'Start';

  constructor(private readonly ctx: TriggersCtx) {
    this.root = document.createElement('div');
    this.root.className = 'le-panel le-rules le-trig';
    this.root.innerHTML = `
      <h3>Triggers</h3>
      <p class="le-hint">A trigger is a block of script that runs when its event happens: <code>on(Entered, { region: R_GATE }, () => { ... })</code>. Pick a trigger on the left to write its body. While the Text view has the cursor, click a region, marker, path or named unit on the map to put its name in the script.</p>
      <div class="le-trig-main">
        <div class="le-trig-side"><div data-role="list"></div></div>
        <div class="le-trig-edit" data-role="edit">
          <div data-role="meta" class="le-row"></div>
          <div class="le-row"><span class="mode-switch" role="group" aria-label="How to show the trigger"><button data-mode="text" title="Script text">Text</button><button data-mode="graph" title="Blocks and wires">Graph</button></span><span class="muted">The variables above the block are shared by every trigger.</span></div>
          <div data-role="text" class="le-trig-text"></div>
          <div data-role="graph" class="le-trig-graph" hidden></div>
          <div data-role="status" class="le-trig-status"></div>
        </div>
      </div>
      <div data-role="objectives"></div>
      <details data-role="api" class="le-api-help"><summary>Mission API reference</summary><div data-role="api-body" class="le-api-body"></div></details>`;
    const q = <T extends HTMLElement>(role: string): T => this.root.querySelector<T>(`[data-role="${role}"]`)!;
    this.listEl = q('list');
    this.metaEl = q('meta');
    this.editEl = q('edit');
    this.textEl = q('text');
    this.graphEl = q('graph');
    this.statusEl = q('status');
    this.objEl = q('objectives');
    this.apiEl = q<HTMLDetailsElement>('api');
    this.apiEl.addEventListener('toggle', () => {
      const body = this.apiEl.querySelector<HTMLElement>('[data-role="api-body"]')!;
      if (this.apiEl.open && !body.firstChild) body.innerHTML = missionApiHtml();
    });
    this.root.addEventListener('click', (ev) => this.onClick(ev));
    this.root.addEventListener('change', (ev) => this.onChange(ev));
    this.textEl.addEventListener('focusout', () => this.flush());
  }

  // --- life cycle ---------------------------------------------------------------------------

  /** Draws the page for the current document. Safe to call after every document change. */
  render(): void {
    if (this.busy) return;
    this.busy = true;
    try {
      const doc = this.ctx.doc();
      const rows = triggerRows(doc);
      if (this.selected >= rows.length) this.selected = rows.length - 1;
      if (this.selected < 0 && rows.length) this.selected = 0;
      setHtml(this.listEl, this.listHtml(doc));
      setHtml(this.metaEl, this.metaHtml(doc));
      setHtml(this.objEl, this.objectivesHtml(doc));
      this.editEl.hidden = rows.length === 0;
      this.syncEditor(doc);
    } finally {
      this.busy = false;
    }
    this.ctx.overlayChanged();
  }

  /** The tab is being left: save pending edits and let the graph stop drawing. */
  hide(): void {
    this.flush();
    this.graph?.hide();
  }

  /** Writes pending edits into the document now. */
  flush(): void {
    clearTimeout(this.timer);
    if (!this.dirty || !this.flow || this.loading || this.busy) return;
    if (!this.flow.syntaxOk) return this.showStatus();
    const doc = this.ctx.doc();
    const r = setTriggerText(doc, this.selected, this.flow.text);
    if (r.error) {
      this.ctx.notice(r.error, false);
      return;
    }
    this.dirty = false;
    if (r.doc === doc) return;
    this.ownTriggers = JSON.stringify(r.doc.triggers);
    this.ctx.commit(r.doc);
  }

  /** Puts a constant at the cursor of the Text view. False when the view is not showing. */
  insertConstant(constant: string): boolean {
    const view = this.text?.view;
    if (!view || this.mode !== 'text' || this.editEl.hidden) {
      this.ctx.notice(this.editEl.hidden ? 'Add a trigger first, then click things on the map to put their names in it.' : 'Switch to the Text view to put a name in the script.', false);
      return false;
    }
    const at = view.state.selection.main;
    view.dispatch({ changes: { from: at.from, to: at.to, insert: constant }, selection: { anchor: at.from + constant.length } });
    view.focus();
    this.ctx.notice(`Inserted ${constant}.`, true);
    return true;
  }

  /** The index of the trigger being edited (-1 when there is none). */
  get selectedIndex(): number {
    return this.selected;
  }

  /**
   * Shows what a picked problem points at: selects trigger `index`, puts the cursor on `line` of its text (1-based, in the text view), or
   * scrolls to the objective `objective`. Nothing animates: the view jumps.
   */
  reveal(index?: number, line?: number, objective?: string): void {
    if (index !== undefined && index !== this.selected) this.select(index);
    else this.render();
    if (objective !== undefined) {
      const row = [...this.objEl.querySelectorAll<HTMLElement>('.le-string')].find((e) => e.dataset.key === objective);
      row?.scrollIntoView({ block: 'nearest' });
      row?.querySelector<HTMLElement>('input')?.focus();
      return;
    }
    const view = this.text?.view;
    if (line === undefined || !view || this.mode !== 'text' || this.selected < 0 || this.editEl.hidden) return;
    const at = view.state.doc.line(Math.min(Math.max(1, line), view.state.doc.lines)).from;
    view.dispatch({ selection: { anchor: at }, scrollIntoView: true });
    view.focus();
  }

  /** The things on the map the selected trigger refers to. */
  highlighted(): Item[] {
    const text = this.flow?.text ?? '';
    if (text !== this.hl.text) this.hl = { text, items: this.editEl.hidden ? [] : referencedItems(this.ctx.doc(), text) };
    return this.hl.items;
  }

  // --- the views ----------------------------------------------------------------------------

  private syncEditor(doc: LevelDoc): void {
    if (this.selected < 0) {
      this.loadedIndex = -1;
      return;
    }
    const sig = constantsSignature(doc);
    const stale = JSON.stringify(doc.triggers) !== this.ownTriggers;
    const want = triggerEditText(doc, this.selected);
    if (!this.flow || sig !== this.sig) this.makeViews(doc, sig);
    const flow = this.flow!;
    const mine = (() => {
      const p = splitScript(flow.text);
      return joinScript(p.header, p.handlers);
    })();
    if (this.loadedIndex !== this.selected || (stale && mine !== want)) {
      this.loading = true;
      flow.loadText(want);
      this.loading = false;
      this.dirty = false;
      this.loadedIndex = this.selected;
    }
    this.ownTriggers = JSON.stringify(doc.triggers);
    this.applyMode();
    this.showStatus();
  }

  /** (Re)makes the document and its views for the level's current names. */
  private makeViews(doc: LevelDoc, sig: string): void {
    const keep = this.flow?.text;
    this.text?.view.destroy();
    this.textEl.replaceChildren();
    this.graph?.element.remove();
    this.graph?.hide();
    this.graph = undefined;
    this.graphEl.replaceChildren();
    const flow = new FlowDocument(hostOf(doc).host);
    this.flow = flow;
    this.sig = sig;
    this.text = createTextView(this.textEl, flow, { stats: () => undefined, constantDocs: MISSION_CONSTANT_DOCS });
    flow.subscribe((change) => {
      if (this.loading || change.origin === 'load') {
        this.showStatus();
        return;
      }
      this.dirty = true;
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.flush(), COMMIT_DELAY_MS);
      this.showStatus();
      this.ctx.overlayChanged();
    });
    if (keep !== undefined && this.loadedIndex >= 0) {
      this.loading = true;
      flow.loadText(keep);
      this.loading = false;
    }
  }

  private applyMode(): void {
    this.textEl.hidden = this.mode !== 'text';
    this.graphEl.hidden = this.mode !== 'graph';
    this.root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === this.mode));
    if (this.mode === 'text') {
      this.graph?.hide();
      this.text?.view.requestMeasure();
      return;
    }
    void this.showGraph();
  }

  private async showGraph(): Promise<void> {
    const flow = this.flow;
    if (!flow) return;
    if (!this.graph) {
      const { GraphView } = await import('../flow/graphView');
      if (this.flow !== flow || this.graph || this.mode !== 'graph') return;
      this.graph = new GraphView({ doc: flow, host: flow.host, notify: (message, ok) => this.ctx.notice(message, ok) });
      this.graphEl.appendChild(this.graph.element);
    }
    void this.graph.show();
  }

  /** The compiler's errors for the trigger on show, each with its line. */
  private showStatus(): void {
    const flow = this.flow;
    if (!flow || this.editEl.hidden) return;
    const lines = flow.errors.slice(0, 6).map((e) => {
      const line = e.from === undefined ? 0 : flow.text.slice(0, e.from).split('\n').length;
      return `<p class="le-warn">${line ? `Line ${line}: ` : ''}${esc(e.message)}</p>`;
    });
    if (flow.errors.length > 6) lines.push(`<p class="muted">${flow.errors.length - 6} more.</p>`);
    if (!flow.syntaxOk && this.dirty) lines.push('<p class="muted">The text has a syntax error, so this change is not in the level yet.</p>');
    setHtml(this.statusEl, lines.join('') || '<p class="muted">No problems in this trigger.</p>');
  }

  // --- markup -------------------------------------------------------------------------------

  private listHtml(doc: LevelDoc): string {
    const rows = triggerRows(doc);
    const items = rows.map(
      (r) => `<div class="le-trig-item" role="button" tabindex="0" data-act="select" data-i="${r.index}" aria-selected="${r.index === this.selected}">
        <span class="le-trig-name">${esc(r.name)}</span><span class="le-tag">${esc(r.event || '?')}</span>${r.enabled ? '' : '<span class="le-tag warn" title="Not armed when the level starts">off</span>'}<span class="le-tag" title="${r.once ? 'Disarms itself after it fires' : 'Fires every time its event happens'}">${r.once ? 'once' : 'repeat'}</span>
      </div>`,
    );
    const at = this.selected;
    return `<div class="le-row"><select data-f="newEvent" aria-label="Event of the new trigger">${TRIGGER_EVENTS.map((e) => `<option value="${e.name}" title="${esc(e.doc)}"${e.name === this.newEvent ? ' selected' : ''}>${e.name}</option>`).join('')}</select><button data-act="add">Add trigger</button></div>
      <div class="le-trig-list">${items.join('') || '<p class="le-empty">No triggers yet. Pick an event and add one.</p>'}</div>
      <div class="le-row"><button data-act="up" title="Move up"${at <= 0 ? ' disabled' : ''}>Up</button><button data-act="down" title="Move down"${at < 0 || at >= rows.length - 1 ? ' disabled' : ''}>Down</button><button data-act="dup"${at < 0 ? ' disabled' : ''}>Duplicate</button><button data-act="del" class="le-danger"${at < 0 ? ' disabled' : ''}>Delete</button></div>
      <p class="muted">${rows.length} of ${TRIGGER_CAPS.triggers}. The order is the order they appear in the script.</p>`;
  }

  private metaHtml(doc: LevelDoc): string {
    const r = triggerRows(doc)[this.selected];
    if (!r) return '';
    return `<label>Name <input data-f="tname" value="${esc(r.name)}" maxlength="32" /></label>
      <span class="muted" title="Use this in the script, for example enable(${esc(r.constant)})">${esc(r.constant || '(no constant)')}</span>
      <label><input type="checkbox" data-f="enabled"${r.enabled ? ' checked' : ''} /> Armed at the start</label>
      <label>Fires <select data-f="once"><option value="repeat"${r.once ? '' : ' selected'}>every time</option><option value="once"${r.once ? ' selected' : ''}>once, then disarms</option></select></label>`;
  }

  private objectivesHtml(doc: LevelDoc): string {
    const list = missionOf(doc).objectives;
    const rows = list.map((o, i) => {
      const k = esc(o.key);
      return `<div class="le-string" data-key="${k}">
        <div class="le-row"><label>Key <input class="le-key" value="${k}" maxlength="32" data-f="okey" data-key="${k}" aria-label="Key of ${k}" /></label>
          <span class="muted" title="Use this in the script, for example objective(${esc(constantOf('objective', o.key) ?? '')}, DONE)">${esc(constantOf('objective', o.key) ?? '')}</span>
          <label>Starts <select data-f="ostate" data-key="${k}">${OBJECTIVE_STATES.map((s) => `<option value="${s}"${s === o.state ? ' selected' : ''}>${s}</option>`).join('')}</select></label></div>
        <input data-f="otext" data-key="${k}" value="${esc(o.text)}" maxlength="${TRIGGER_CAPS.text}" placeholder="What the player sees" aria-label="Text of ${k}" />
        <div class="le-row"><button data-act="oup" data-key="${k}"${i === 0 ? ' disabled' : ''}>Up</button><button data-act="odown" data-key="${k}"${i === list.length - 1 ? ' disabled' : ''}>Down</button><button data-act="odup" data-key="${k}">Duplicate</button><button data-act="odel" data-key="${k}" class="le-danger">Delete</button></div>
      </div>`;
    });
    return `<h4>Objectives</h4>
      <p class="le-hint">What the player sees in the objectives panel. The script sets them with <code>objective(O_KEY, DONE)</code>.</p>
      <div class="le-row"><button data-act="oadd">Add an objective</button><span class="muted">${list.length} of ${TRIGGER_CAPS.objectives}</span></div>
      ${rows.join('') || '<p class="le-empty">No objectives yet.</p>'}`;
  }

  // --- events -------------------------------------------------------------------------------

  private apply(r: { doc: LevelDoc; error?: string }): boolean {
    if (r.error) this.ctx.notice(r.error, false);
    if (r.doc === this.ctx.doc()) return false;
    this.ctx.commit(r.doc);
    return true;
  }

  private select(i: number): void {
    if (i === this.selected) return;
    this.flush();
    if (this.dirty) {
      this.ctx.notice('Fix the syntax error in this trigger before opening another one.', false);
      return;
    }
    this.selected = i;
    this.render();
  }

  private onClick(ev: Event): void {
    const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-act], [data-mode]');
    if (!el || !this.root.contains(el)) return;
    if (el.dataset.mode) {
      this.mode = el.dataset.mode as Mode;
      this.applyMode();
      return;
    }
    const act = el.dataset.act!;
    if (act === 'select') return this.select(Number(el.dataset.i));
    this.flush();
    if (this.dirty) return void this.ctx.notice('Fix the syntax error in this trigger first.', false);
    const doc = this.ctx.doc();
    const key = el.dataset.key ?? '';
    if (act === 'add') {
      const r = addTrigger(doc, this.newEvent);
      if (r.index !== undefined) this.selected = r.index;
      this.apply(r);
      return this.render();
    }
    if (act === 'up' || act === 'down') {
      const delta = act === 'up' ? -1 : 1;
      if (this.apply({ doc: moveTrigger(doc, this.selected, delta) })) this.selected += delta;
      return this.render();
    }
    if (act === 'dup') {
      const r = duplicateTrigger(doc, this.selected);
      if (r.index !== undefined) this.selected = r.index;
      this.apply(r);
      return this.render();
    }
    if (act === 'del') {
      const uses = triggerUses(doc, this.selected);
      const name = triggerRows(doc)[this.selected]?.name ?? '';
      const go = (): void => {
        this.apply({ doc: removeTrigger(doc, this.selected) });
        this.render();
      };
      if (!uses) return go();
      void this.ctx.confirm(`<p>The script still refers to <b>T_${esc(name.toUpperCase())}</b> ${uses} time${uses === 1 ? '' : 's'}. Delete the trigger anyway? The script will then show an error where it is used.</p>`, 'Delete trigger').then((yes) => yes && go());
      return;
    }
    if (act === 'oadd') return void this.apply(addObjective(doc));
    if (act === 'oup' || act === 'odown') return void this.apply({ doc: moveObjective(doc, key, act === 'oup' ? -1 : 1) });
    if (act === 'odup') return void this.apply(duplicateObjective(doc, key));
    if (act === 'odel') {
      const c = constantOf('objective', key);
      const uses = c ? (missionOf(doc).script.split(c).length - 1) : 0;
      const go = (): void => void this.apply({ doc: removeObjective(doc, key) });
      if (!uses) return go();
      void this.ctx.confirm(`<p>The script still mentions <b>${esc(c ?? '')}</b>. Delete the objective anyway?</p>`, 'Delete objective').then((yes) => yes && go());
    }
  }

  private onChange(ev: Event): void {
    const el = ev.target as HTMLInputElement | HTMLSelectElement;
    const f = el.dataset?.f;
    if (!f) return;
    const doc = this.ctx.doc();
    const key = el.dataset.key ?? '';
    if (f === 'newEvent') {
      this.newEvent = el.value;
      return;
    }
    this.flush();
    if (f === 'tname') this.apply(renameTrigger(doc, this.selected, el.value));
    else if (f === 'enabled') this.apply({ doc: setTriggerMeta(doc, this.selected, { enabled: (el as HTMLInputElement).checked }) });
    else if (f === 'once') this.apply({ doc: setTriggerMeta(doc, this.selected, { once: el.value === 'once' }) });
    else if (f === 'okey') this.apply(renameObjective(doc, key, el.value));
    else if (f === 'otext') this.apply({ doc: setObjective(doc, key, { text: el.value }) });
    else if (f === 'ostate') this.apply({ doc: setObjective(doc, key, { state: el.value as ObjectiveState }) });
    this.render(); // a refused edit puts the old value back
  }
}

/** Sets the markup only when it differs, so a redraw never replaces a button between a mouse press and its release. */
function setHtml(el: HTMLElement, html: string): void {
  const held = el as HTMLElement & { _html?: string };
  if (held._html === html) return;
  const active = document.activeElement;
  const focus = active instanceof HTMLElement && el.contains(active) ? { f: active.dataset.f, key: active.dataset.key, act: active.dataset.act } : undefined;
  held._html = html;
  el.innerHTML = html;
  if (!focus) return;
  [...el.querySelectorAll<HTMLElement>('[data-f], [data-act]')].find((e) => e.dataset.f === focus.f && e.dataset.key === focus.key && e.dataset.act === focus.act)?.focus();
}
