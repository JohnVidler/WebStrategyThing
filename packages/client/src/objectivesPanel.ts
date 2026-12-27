/*
 * The mission objectives panel: a small glass panel at the top left of the playfield, shown only while the match has a
 * mission with at least one visible objective. Rebuilt only when a `missionState` message arrives (never per frame).
 * The decisions about what to list and what changed live in `objectives.ts`; this file is the DOM. See STYLE.md,
 * "Mission objectives".
 */
import { keyTags } from './keyTags';
import { clockText, objectivesSummary, updateObjectives, type MissionObjective, type ObjectiveRow } from './objectives';
import { reduceMotion } from './settings';

const SVG = 'http://www.w3.org/2000/svg';

/** The drawn mark for a done (tick) or failed (cross) objective; a stroke that draws in unless Reduce motion is on. */
function mark(state: ObjectiveRow['state'], fresh: boolean): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('class', `obj-mark${fresh && !reduceMotion() ? ' fresh' : ''}`);
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  if (state === 'done') path.setAttribute('d', 'M3 8.5 L6.5 12 L13 4.5');
  else if (state === 'failed') path.setAttribute('d', 'M4 4 L12 12 M12 4 L4 12');
  else path.setAttribute('d', 'M8 4 A4 4 0 1 1 7.99 4');
  path.setAttribute('pathLength', '1');
  svg.append(path);
  return svg;
}

export class ObjectivesPanel {
  private readonly root: HTMLDivElement;
  private readonly head: HTMLButtonElement;
  private readonly summary: HTMLSpanElement;
  private readonly list: HTMLUListElement;
  /** The objectives last received; undefined until the first message of a connection. */
  private last: readonly MissionObjective[] | undefined;
  private collapsed = false;

  /** `play` makes a sound by tag (the caller passes `playSound`); `host` is the playfield element. */
  constructor(
    host: HTMLElement,
    private readonly play: (tag: string) => void,
  ) {
    this.head = document.createElement('button');
    this.head.type = 'button';
    this.head.className = 'objectives-head';
    const title = document.createElement('span');
    title.textContent = 'Objectives';
    this.summary = document.createElement('span');
    this.summary.className = 'objectives-count';
    this.head.append(title, this.summary);
    this.head.onclick = () => this.setCollapsed(!this.collapsed);
    this.list = document.createElement('ul');
    this.list.className = 'objectives-list';
    this.root = document.createElement('div');
    this.root.id = 'objectives';
    this.root.hidden = true;
    this.root.setAttribute('role', 'region');
    this.root.setAttribute('aria-label', 'Mission objectives');
    this.root.append(this.head, this.list);
    host.append(this.root);
    this.setCollapsed(false);
  }

  /** A new connection (a fresh `welcome`): forget the old state so the next one is shown without highlights. */
  reset(): void {
    this.last = undefined;
    this.root.hidden = true;
    this.list.replaceChildren();
  }

  /** A `missionState` message arrived: rebuild the list, and highlight and sound what changed since the last one. */
  update(objectives: readonly MissionObjective[], clock?: { seconds: number; limit: boolean }): void {
    const result = updateObjectives(this.last, objectives);
    this.last = objectives;
    const clockLine = clockText(clock);
    this.root.hidden = result.rows.length === 0 && !clockLine;
    this.list.replaceChildren();
    const fresh = new Set([...result.done, ...result.failed, ...result.revealed]);
    for (const row of result.rows) {
      const item = document.createElement('li');
      item.className = `obj-${row.state}${fresh.has(row.key) ? ' fresh' : ''}`;
      const text = document.createElement('span');
      text.className = 'obj-text';
      text.textContent = keyTags(row.text);
      item.append(mark(row.state, result.done.includes(row.key) || result.failed.includes(row.key)), text);
      this.list.append(item);
    }
    if (clockLine) {
      const item = document.createElement('li');
      item.className = `obj-clock${clock!.limit && clock!.seconds <= 60 ? ' urgent' : ''}`;
      item.textContent = clockLine;
      this.list.append(item);
    }
    this.summary.textContent = objectivesSummary(result.rows);
    if (result.done.length) this.play('ui.confirm');
    if (result.failed.length) this.play('ui.error');
    // Folded up, the header carries the news instead.
    if (fresh.size && this.collapsed && !reduceMotion()) {
      this.head.classList.remove('news');
      void this.head.offsetWidth;
      this.head.classList.add('news');
    }
  }

  private setCollapsed(collapsed: boolean): void {
    this.collapsed = collapsed;
    this.root.classList.toggle('collapsed', collapsed);
    this.head.setAttribute('aria-expanded', String(!collapsed));
    this.head.title = collapsed ? 'Show the objectives' : 'Fold the objectives away';
    if (!collapsed) this.head.classList.remove('news');
  }
}
