import { MISSION_EVENTS, type LevelDoc } from '@wst/engine';
import { createTextView, type TextView } from '../editor';
import { FlowDocument } from '../flow/FlowDocument';
import type { GraphView } from '../flow/graphView';
import { levelScript, type LevelScript } from './missionCheck';
import { addObjective, addTrigger, deleteObjective, deleteTrigger, duplicateTrigger, missionOf, moveTrigger, OBJECTIVE_STATE_NAMES, setObjective, setScript, setTriggerMeta, triggerRows } from './missionScript';
import type { Item } from './objects';
import { referencedItems } from './pick';
import { esc, type PageHandle, type PageHost } from './pageKit';

/**
 * The Triggers tab. Left: the list of triggers (name, event, armed at the start, once or repeat; add, duplicate, move, delete) and the
 * level's objectives. Right: the script as text (or as a graph), with the level's constants (`R_`, `MK_`, `P_`, `U_`, `F_`, `T_`, `C_`, `S_`,
 * `O_`) known to autocomplete, hover and the checker. The editor and the graph are built for the mission host, so they offer no unit calls.
 * The map beside the page stays live: clicking a region, marker, path or named unit puts its constant at the cursor, and picking a trigger
 * outlines what it refers to.
 */

export interface TriggersHost extends PageHost {
  /** Outlines these things on the map (an empty list clears it). */
  highlight(items: readonly Item[]): void;
}

export interface TriggersHandle extends PageHandle {
  /** Puts text at the cursor of the script editor (a constant picked on the map); false when there is no editor to put it in. */
  insert(text: string): boolean;
  /** Selects a trigger by position and shows its text; `at` is an offset in the script to put the cursor on. */
  select(index: number, at?: number): void;
}

const COMMIT_DELAY_MS = 250;
type Mode = 'text' | 'graph';

export function mountTriggers(host: TriggersHost): TriggersHandle {
  let selected = 0;
  let mode: Mode = 'text';
  let shown: LevelDoc | undefined;
  let level: LevelScript | undefined;
  let signature = '';
  let fdoc: FlowDocument | undefined;
  let text: TextView | undefined;
  let graph: GraphView | undefined;
  let graphLoading: Promise<GraphView> | undefined;
  let unsubscribe: (() => void) | undefined;
  let timer: number | undefined;
  let editorSlot: HTMLElement;
  let graphSlot: HTMLElement;
  let listSlot: HTMLElement;

  const q = <T extends HTMLElement>(sel: string): T => host.root.querySelector<T>(sel)!;

  // --- committing what was typed -----------------------------------------------------------------

  const commitText = (): void => {
    clearTimeout(timer);
    timer = undefined;
    if (!fdoc) return;
    const next = setScript(host.doc(), fdoc.text);
    if (next !== host.doc()) host.commit(next);
    shown = host.doc();
    drawList();
  };
  const schedule = (): void => {
    clearTimeout(timer);
    timer = window.setTimeout(commitText, COMMIT_DELAY_MS);
  };

  // --- the script editor -------------------------------------------------------------------------

  const sigOf = (l: LevelScript): string => [...l.names.constants.keys()].join(',');

  const teardownEditor = (): void => {
    unsubscribe?.();
    unsubscribe = undefined;
    text?.view.destroy();
    text = undefined;
    graph?.element.remove();
    graph = undefined;
    graphLoading = undefined;
    fdoc = undefined;
  };

  /** Builds the document, text view and (if shown) graph for the level as it is now. */
  const buildEditor = (): void => {
    teardownEditor();
    const doc = host.doc();
    level = levelScript(doc);
    signature = sigOf(level);
    const current = level;
    fdoc = new FlowDocument(current.host);
    fdoc.loadText(missionOf(doc).script);
    editorSlot.innerHTML = '';
    text = createTextView(editorSlot, fdoc, { stats: () => undefined, constants: () => current.docs });
    unsubscribe = fdoc.subscribe((c) => {
      if (c.origin === 'external') return;
      schedule();
    });
    // The text view loses focus when the page is left: commit then, so Save never misses the last keystrokes.
    text.view.contentDOM.addEventListener('blur', commitText);
    if (mode === 'graph') void showGraph();
  };

  const showGraph = (): Promise<void> => {
    if (!fdoc || !level) return Promise.resolve();
    const doc = fdoc;
    const lvl = level;
    graphLoading ??= import('../flow/graphView').then(({ GraphView: View }) => {
      const view = new View({ doc, host: lvl.host, notify: (message, ok) => host.notice(message, ok) });
      graphSlot.appendChild(view.element);
      graph = view;
      return view;
    });
    return graphLoading.then((g) => g.show());
  };

  const setMode = (next: Mode): void => {
    mode = next;
    const views = q('.code-views');
    views.dataset.mode = next;
    graphSlot.hidden = next === 'text';
    editorSlot.hidden = next === 'graph';
    host.root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === next));
    if (next === 'graph') void showGraph();
    else {
      graph?.hide();
      text?.view.requestMeasure();
    }
  };

  // --- the list ----------------------------------------------------------------------------------

  const drawList = (): void => {
    const doc = host.doc();
    const rows = triggerRows(doc);
    if (selected >= rows.length) selected = rows.length - 1;
    if (selected < 0 && rows.length) selected = 0;
    const m = missionOf(doc);
    const row = rows[selected];
    listSlot.innerHTML = `
      <div class="le-row le-trig-add">
        <select id="le-t-event" aria-label="Event for a new trigger">${MISSION_EVENTS.map((e) => `<option value="${e.name}"${e.name === 'Start' ? ' selected' : ''} title="${esc(e.doc)}">${e.name}</option>`).join('')}</select>
        <button type="button" id="le-t-add" class="primary" title="Add a trigger for the chosen event">Add</button>
      </div>
      <ul class="le-trig-items" role="listbox" aria-label="Triggers">${rows.length ? rows.map((r) => `<li role="option" tabindex="0" data-i="${r.index}" aria-selected="${r.index === selected}" class="${r.index === selected ? 'sel' : ''}${r.meta.enabled ? '' : ' off'}">
        <span class="le-t-name">${esc(r.meta.name)}</span><span class="le-t-event">${esc(r.event || '?')}</span>
        <span class="le-t-flags muted">${r.meta.enabled ? '' : 'off · '}${r.meta.once ? 'once' : 'repeat'}</span></li>`).join('') : '<li class="le-empty">No triggers yet.</li>'}</ul>
      <div class="le-row le-trig-ops">
        <button type="button" id="le-t-dup" title="Copy the selected trigger"${row ? '' : ' disabled'}>Duplicate</button>
        <button type="button" id="le-t-up" title="Move up"${row && selected > 0 ? '' : ' disabled'} aria-label="Move up">↑</button>
        <button type="button" id="le-t-down" title="Move down"${row && selected < rows.length - 1 ? '' : ' disabled'} aria-label="Move down">↓</button>
        <button type="button" id="le-t-del" title="Delete the selected trigger (undo brings it back)"${row ? '' : ' disabled'}>Delete</button>
      </div>
      ${row ? `<div class="le-trig-meta">
        <label class="block">Name <input id="le-t-name" value="${esc(row.meta.name)}" maxlength="32" spellcheck="false" /></label>
        <p class="muted le-t-const">Constant <code>T_${esc(row.meta.name.toUpperCase())}</code> for <code>enable</code> and <code>disable</code></p>
        <label class="le-check"><input id="le-t-enabled" type="checkbox"${row.meta.enabled ? ' checked' : ''} /> Armed when the match starts</label>
        <label class="le-check"><input id="le-t-once" type="checkbox"${row.meta.once ? ' checked' : ''} /> Fires once, then disarms itself</label>
      </div>` : ''}
      <details class="le-objectives"${m.objectives.length ? ' open' : ''}>
        <summary>Objectives (${m.objectives.length})</summary>
        <p class="muted">Shown to the player; change them with <code>objective(O_KEY, DONE)</code>.</p>
        ${m.objectives.map((o, i) => `<div class="le-obj" data-o="${i}">
          <input class="le-o-key" value="${esc(o.key)}" maxlength="32" aria-label="Objective key" spellcheck="false" />
          <select class="le-o-state" aria-label="State at the start">${OBJECTIVE_STATE_NAMES.map((s) => `<option${s === o.state ? ' selected' : ''}>${s}</option>`).join('')}</select>
          <button type="button" class="le-o-del" aria-label="Delete objective ${esc(o.key)}" title="Delete">×</button>
          <input class="le-o-text" value="${esc(o.text)}" maxlength="200" placeholder="What the player sees" aria-label="Objective text" />
        </div>`).join('')}
        <button type="button" id="le-o-add">Add objective</button>
      </details>`;
    wireList(rows.length);
  };

  /** Runs an edit of the document as one undo step, then redraws the list (and the editor, when the script moved under it). */
  const apply = (next: LevelDoc, select?: number): void => {
    commitText();
    if (next === host.doc()) return;
    if (select !== undefined) selected = select;
    host.commit(next);
    syncNow();
  };

  const wireList = (count: number): void => {
    const doc = () => {
      commitText();
      return host.doc();
    };
    q<HTMLButtonElement>('#le-t-add').onclick = () => {
      const before = triggerRows(doc()).length;
      const next = addTrigger(host.doc(), q<HTMLSelectElement>('#le-t-event').value);
      if (next === host.doc()) {
        host.notice('A level can hold 64 triggers.');
        return;
      }
      apply(next, before);
      // The cursor goes inside the new trigger's body, ready to type.
      const row = triggerRows(host.doc())[before];
      const body = row ? missionOf(host.doc()).script.slice(row.from, row.to).indexOf('{\n  ') : -1;
      select(before, row && body >= 0 ? row.from + body + 4 : row?.from);
    };
    listSlot.querySelectorAll<HTMLElement>('.le-trig-items li[data-i]').forEach((li) => {
      const go = () => select(Number(li.dataset.i));
      li.onclick = go;
      li.onkeydown = (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          go();
        }
      };
    });
    const bind = (id: string, fn: () => void): void => {
      const b = listSlot.querySelector<HTMLButtonElement>(`#${id}`);
      if (b) b.onclick = fn;
    };
    bind('le-t-dup', () => apply(duplicateTrigger(doc(), selected), selected + 1));
    bind('le-t-up', () => apply(moveTrigger(doc(), selected, -1), selected - 1));
    bind('le-t-down', () => apply(moveTrigger(doc(), selected, 1), selected + 1));
    bind('le-t-del', () => apply(deleteTrigger(doc(), selected), Math.max(0, Math.min(selected, count - 2))));
    const name = listSlot.querySelector<HTMLInputElement>('#le-t-name');
    if (name)
      name.onchange = () => {
        const r = setTriggerMeta(doc(), selected, { name: name.value });
        if (r.error) {
          host.notice(r.error);
          name.value = triggerRows(host.doc())[selected]?.meta.name ?? '';
        } else apply(r.doc);
      };
    const flag = (id: string, key: 'enabled' | 'once'): void => {
      const box = listSlot.querySelector<HTMLInputElement>(`#${id}`);
      if (box) box.onchange = () => apply(setTriggerMeta(doc(), selected, { [key]: box.checked }).doc);
    };
    flag('le-t-enabled', 'enabled');
    flag('le-t-once', 'once');
    bind('le-o-add', () => apply(addObjective(doc())));
    listSlot.querySelectorAll<HTMLElement>('.le-obj').forEach((row) => {
      const i = Number(row.dataset.o);
      const f = <T extends HTMLElement>(sel: string): T => row.querySelector<T>(sel)!;
      const key = f<HTMLInputElement>('.le-o-key');
      key.onchange = () => {
        const r = setObjective(doc(), i, { key: key.value });
        if (r.error) {
          host.notice(r.error);
          key.value = missionOf(host.doc()).objectives[i]?.key ?? '';
        } else apply(r.doc);
      };
      f<HTMLInputElement>('.le-o-text').onchange = () => apply(setObjective(doc(), i, { text: f<HTMLInputElement>('.le-o-text').value }).doc);
      f<HTMLSelectElement>('.le-o-state').onchange = () => apply(setObjective(doc(), i, { state: f<HTMLSelectElement>('.le-o-state').value as 'hidden' }).doc);
      f<HTMLButtonElement>('.le-o-del').onclick = () => apply(deleteObjective(doc(), i));
    });
  };

  // --- selection and the map ---------------------------------------------------------------------

  const select = (index: number, at?: number): void => {
    commitText();
    selected = index;
    drawList();
    const row = triggerRows(host.doc())[index];
    host.highlight(row ? referencedItems(host.doc(), missionOf(host.doc()).script.slice(row.from, row.to)) : []);
    if (!row || !text || !fdoc || fdoc.text !== missionOf(host.doc()).script) return;
    const view = text.view;
    const pos = at === undefined ? undefined : Math.max(0, Math.min(view.state.doc.length, at));
    view.dispatch({ selection: { anchor: pos ?? row.from }, scrollIntoView: true });
    if (mode === 'text' && pos !== undefined) view.focus();
  };

  // --- drawing the page --------------------------------------------------------------------------

  const render = (): void => {
    clearTimeout(timer);
    teardownEditor();
    shown = host.doc();
    host.root.innerHTML = `<div class="le-trig">
      <aside class="le-trig-list" id="le-t-list" aria-label="Triggers"></aside>
      <section class="le-trig-main">
        <div class="le-trig-bar">
          <span class="mode-switch" role="group" aria-label="How to show the script">
            <button type="button" data-mode="text" class="active" title="The script as text. Ctrl+Space completes; hover a call for its docs">Text</button>
            <button type="button" data-mode="graph" title="The script as blocks and wires">Graph</button>
          </span>
          <span class="muted le-trig-hint">Click a region, marker, path or named unit on the map to put its name at the cursor.</span>
          <a class="le-trig-docs" href="docs.html#/mission" target="_blank" rel="noopener" title="The mission script reference, in a new tab">Reference ↗</a>
          <button type="button" id="le-t-wide" aria-pressed="false" title="Use the whole window (the map is hidden)">Wide</button>
        </div>
        <div class="code-views" data-mode="text">
          <div class="graph-slot" hidden></div>
          <div class="editor-host le-trig-editor"></div>
        </div>
      </section>
    </div>`;
    listSlot = q('#le-t-list');
    graphSlot = q('.graph-slot');
    editorSlot = q('.le-trig-editor');
    host.root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => (b.onclick = () => setMode(b.dataset.mode as Mode)));
    q<HTMLButtonElement>('#le-t-wide').onclick = (ev) => {
      const on = host.root.classList.toggle('wide');
      (ev.currentTarget as HTMLElement).setAttribute('aria-pressed', String(on));
      text?.view.requestMeasure();
    };
    buildEditor();
    setMode(mode);
    drawList();
    const row = triggerRows(host.doc())[selected];
    host.highlight(row ? referencedItems(host.doc(), missionOf(host.doc()).script.slice(row.from, row.to)) : []);
  };

  /** Brings the page up to date with the document after a change made elsewhere (or by this page). */
  const syncNow = (): void => {
    const doc = host.doc();
    if (doc === shown || !fdoc || !level) return;
    shown = doc;
    const lvl = levelScript(doc);
    const script = missionOf(doc).script;
    const editing = text?.view.hasFocus === true;
    if (sigOf(lvl) !== signature) {
      // A name was added, renamed or removed: the editor's host (its constants) changes with it.
      if (editing) commitText();
      const keep = selected;
      buildEditor();
      selected = keep;
    } else if (script !== fdoc.text && !editing) {
      fdoc.loadText(script, {}, 'external');
    }
    drawList();
  };

  return {
    render,
    sync: syncNow,
    flush: commitText,
    dispose() {
      commitText();
      teardownEditor();
      host.highlight([]);
      host.root.classList.remove('wide');
      host.root.innerHTML = '';
    },
    insert(constant) {
      if (!text || mode !== 'text') return false;
      const view = text.view;
      view.dispatch(view.state.replaceSelection(constant));
      view.focus();
      return true;
    },
    select,
  };
}
