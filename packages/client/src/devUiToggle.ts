/**
 * The "Hide dev buttons" switch at the bottom right of every screen, for seeing the game as players do. It only hides:
 * a class on <body> and one style rule, so screens built later are covered too. Dev builds only (main.ts imports this
 * behind `__WST_DEV_TOOLS__`). New dev-only UI needs one of the selectors below, or the `dev-only` class.
 */
const KEY = 'wst-dev-ui-hidden';
const HIDDEN = [
  '#dev-button',
  '#dev-panel',
  '.dev-target',
  '.dev-panel-inline',
  '.dev-only',
  '#menu-level-editor',
  '#camp-editor',
  '.camp-edit',
  '#le-b-npc',
];

export function installDevUiToggle(): void {
  const style = document.createElement('style');
  style.textContent = `
${HIDDEN.map((s) => `body.hide-dev-ui ${s}`).join(',\n')} { display: none !important; }
#dev-ui-toggle { position: fixed; right: 2px; bottom: 2px; z-index: 2147483647; width: auto; margin: 0; padding: 1px 5px; font-size: 10px; line-height: 14px; border: 1px dashed var(--bad); border-radius: 4px; background: var(--panel); color: var(--bad); opacity: 0.6; cursor: pointer; }
#dev-ui-toggle:hover, #dev-ui-toggle:focus-visible { opacity: 1; }`;
  const button = Object.assign(document.createElement('button'), { id: 'dev-ui-toggle', type: 'button' });
  const show = (hidden: boolean) => {
    document.body.classList.toggle('hide-dev-ui', hidden);
    button.textContent = hidden ? 'Show dev buttons' : 'Hide dev buttons';
    button.setAttribute('aria-pressed', String(hidden));
  };
  button.onclick = () => {
    const hidden = !document.body.classList.contains('hide-dev-ui');
    localStorage.setItem(KEY, hidden ? '1' : '0');
    show(hidden);
  };
  show(localStorage.getItem(KEY) === '1');
  document.head.append(style);
  document.body.append(button);
}
