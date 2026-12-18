import {
  callSignature,
  configToText,
  hostBlocks,
  type BlockTable,
  type BuiltinSig,
  type EventTable,
  type FlowHost,
} from '@wst/engine';

/*
 * Reference pages built from a script host's own metadata (its calls, events, blocks and constants). Each function
 * takes the host's tables, so the unit manual and the mission script manual are made by the same code and can only
 * list their own names. Pure strings: no DOM.
 */

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
export const KIND_LABEL = { query: 'query', action: 'action', config: 'runtime setting' } as const;

export const configText = (f: { name: string; type: string; default: unknown }) =>
  `<code>${f.name}</code> <span class="note">(${f.type === 'ints' ? 'list' : f.type}${Array.isArray(f.default) ? '' : `, default ${f.default === '' ? "''" : String(f.default)}`})</span>`;

/** Groups in the order calls first mention them. */
export const apiGroups = (api: readonly BuiltinSig[]): string[] => [...new Set(api.map((b) => b.group ?? ''))].filter(Boolean);

/** One group's call reference: `<h1>` and a block per call. */
export function apiGroupHtml(api: readonly BuiltinSig[], group: string): string {
  return `<h1>${esc(group)}</h1>${api
    .filter((b) => b.group === group)
    .map(
      (b) => `<div class="fn" id="${b.name}">
          <span class="meta">${KIND_LABEL[b.kind]}${b.cost ? ` · +${b.cost} cycles` : ''}</span>
          <div class="sig">${callSignature(b)}</div>
          <p>${esc(b.doc ?? '')}</p>
        </div>`,
    )
    .join('')}`;
}

/** Every call in one table, sorted by name; links go to `#/<prefix>/<group>#<name>`. */
export function apiIndexHtml(api: readonly BuiltinSig[], prefix: string, title: string): string {
  return `<h1>${esc(title)}</h1><div class="table-wrap"><table>
      <tr><th>Function</th><th>Kind</th><th>Extra cycles</th><th>Group</th><th>Description</th></tr>
      ${[...api]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((b) => `<tr><td><a href="#/${prefix}/${slug(b.group ?? '')}#${b.name}"><code>${callSignature(b)}</code></a></td>
          <td>${KIND_LABEL[b.kind]}</td><td>${b.cost}</td><td>${esc(b.group ?? '')}</td><td>${esc(b.doc ?? '')}</td></tr>`)
        .join('')}
    </table></div>`;
}

/** The rows of an events table (name, parameters, settings, when it is raised). */
export function eventRowsHtml(events: EventTable): string {
  return events.defs
    .map(
      (e) => `<tr id="${e.name}"><td><code>${e.name}</code>${e.multi ? '<br><span class="note">several blocks allowed</span>' : ''}</td>
            <td>${e.params.map((p) => `<code>${p}</code>`).join(', ') || '—'}</td>
            <td>${e.config.map(configText).join('<br>') || '—'}</td><td>${esc(e.doc)}</td></tr>`,
    )
    .join('');
}

export const eventsTableHtml = (events: EventTable): string =>
  `<div class="table-wrap"><table>
        <tr><th>Event</th><th>Parameters</th><th>Settings</th><th>Raised when</th></tr>
        ${eventRowsHtml(events)}
      </table></div>`;

/** The rows of the built-in blocks table. */
export function blockRowsHtml(blocks: BlockTable, host: FlowHost): string {
  return blocks.defs
    .map(
      (b) => `<tr><td><code>${b.name}</code><br><span class="muted">${b.group}</span></td><td>${b.doc}</td><td>${
        b.settings.map((f) => `<code>${f.name}</code> (${configToText(b.name, f, undefined, host) || "''"}): ${f.doc}`).join('<br>') || '—'
      }</td><td>${b.emits?.map((e) => `<code>${e}</code>`).join(', ') ?? '—'}</td></tr>`,
    )
    .join('');
}

export const hostBlockRowsHtml = (host: FlowHost): string => blockRowsHtml(hostBlocks(host), host);

/** A constants table. */
export function constantsTableHtml(constants: readonly (readonly [string, number, string])[]): string {
  return `<div class="table-wrap"><table>
      <tr><th>Name</th><th>Value</th><th>Meaning</th></tr>
      ${constants.map(([n, v, d]) => `<tr><td><code>${n}</code></td><td>${v}</td><td>${esc(d)}</td></tr>`).join('')}
    </table></div>`;
}
