/**
 * Dev-only building blocks for the small "Dev" panels that sit on screens Dev Options does not reach (main menu,
 * campaign overview, briefing, level editor). Import this only through a dynamic `import()` behind `__WST_DEV_TOOLS__`
 * (or `devMode()`), so a production build contains none of it; the class name below is one of the Dockerfile's marker strings.
 */

/** A collapsible panel labelled "Dev" (collapsed unless `open`); `build` fills its body. No timers, no animation. */
export function devPanel(title: string, build: (body: HTMLElement) => void, open = false): HTMLDetailsElement {
  const box = document.createElement('details');
  box.className = 'dev-panel-inline';
  box.open = open;
  const head = document.createElement('summary');
  head.append(Object.assign(document.createElement('b'), { textContent: 'Dev' }), ` ${title}`);
  const body = document.createElement('div');
  body.className = 'dev-panel-inline-body';
  box.append(head, body);
  build(body);
  return box;
}

export function devButton(label: string, onClick: () => void, title = ''): HTMLButtonElement {
  return Object.assign(document.createElement('button'), { type: 'button', textContent: label, title, onclick: onClick });
}

/** A row of controls. */
export function devRow(...content: (Node | string)[]): HTMLDivElement {
  const row = document.createElement('div');
  row.className = 'dev-panel-row';
  row.append(...content);
  return row;
}

export function devCheck(label: string, checked = false): { label: HTMLLabelElement; input: HTMLInputElement } {
  const input = Object.assign(document.createElement('input'), { type: 'checkbox', checked });
  const el = document.createElement('label');
  el.append(input, ` ${label}`);
  return { label: el, input };
}

export function devNumber(value: number, min: number, max: number): HTMLInputElement {
  return Object.assign(document.createElement('input'), { type: 'number', value: String(value), min: String(min), max: String(max) });
}

export function devSelect(options: readonly { value: string; label: string }[]): HTMLSelectElement {
  const s = document.createElement('select');
  for (const o of options) s.append(Object.assign(document.createElement('option'), { value: o.value, textContent: o.label }));
  return s;
}

/** A read-out; set `.textContent`. */
export function devOut(): HTMLPreElement {
  return Object.assign(document.createElement('pre'), { className: 'dev-panel-out' });
}
