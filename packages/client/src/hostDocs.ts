import { API_GROUPS, callSignature, configToText, FLOW_HOST, hostBlocks, hostEvents, SCRIPT_CONSTANT_DOCS, type FlowHost } from '@wst/engine';

/*
 * Reference tables generated from one host: its events, blocks, calls and constants. The in-game docs build the unit
 * script pages from `FLOW_HOST` (the default everywhere); the level editor builds the trigger pages from the mission
 * host. Each takes the host it documents and reads nothing else, so no name of one script kind shows up in the other's.
 */

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const KIND_LABEL = { query: 'query', action: 'action', config: 'runtime setting' } as const;

const configText = (f: { name: string; type: string; default: unknown }) =>
  `<code>${f.name}</code> <span class="note">(${f.type === 'ints' ? 'list' : f.type}${Array.isArray(f.default) ? '' : `, default ${f.default === '' ? "''" : String(f.default)}`})</span>`;

/** The groups of a host's calls, in the order the reference lists them (the unit host has a fixed order; any other, first use). */
export function apiGroups(host: FlowHost = FLOW_HOST): readonly string[] {
  if (host === FLOW_HOST) return API_GROUPS;
  const groups: string[] = [];
  for (const b of host.api) if (b.group && !groups.includes(b.group)) groups.push(b.group);
  return groups;
}

/** The rows of the events table (one `<tr>` per event of the host). */
export function eventRows(host: FlowHost = FLOW_HOST): string {
  return hostEvents(host)
    .defs.map(
      (e) => `<tr id="${e.name}"><td><code>${e.name}</code>${e.multi ? '<br><span class="note">several blocks allowed</span>' : ''}</td>
            <td>${e.params.map((p) => `<code>${p}</code>`).join(', ') || '—'}</td>
            <td>${e.config.map(configText).join('<br>') || '—'}</td><td>${esc(e.doc)}</td></tr>`,
    )
    .join('');
}

/** The rows of the built-in blocks table (empty for a host with none). */
export function blockRows(host: FlowHost = FLOW_HOST): string {
  return hostBlocks(host)
    .defs.map(
      (b) => `<tr><td><code>${b.name}</code><br><span class="muted">${b.group}</span></td><td>${b.doc}</td><td>${
        b.settings.map((f) => `<code>${f.name}</code> (${configToText(b.name, f, undefined, host) || "''"}): ${f.doc}`).join('<br>') || '—'
      }</td><td>${b.emits?.map((e) => `<code>${e}</code>`).join(', ') ?? '—'}</td></tr>`,
    )
    .join('');
}

/** One group's calls with their signatures and help. */
export function apiGroupHtml(host: FlowHost, group: string): string {
  const fns = host.api.filter((b) => b.group === group);
  return `<h1>${esc(group)}</h1>${fns
    .map(
      (b) => `<div class="fn" id="${b.name}">
          <span class="meta">${KIND_LABEL[b.kind]}${b.cost ? ` · +${b.cost} cycles` : ''}</span>
          <div class="sig">${callSignature(b)}</div>
          <p>${esc(b.doc ?? '')}</p>
        </div>`,
    )
    .join('')}`;
}

/** The rows of the all-functions table, sorted by name. */
export function apiIndexRows(host: FlowHost = FLOW_HOST): string {
  return [...host.api]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((b) => `<tr><td><a href="#/api/${slug(b.group ?? '')}#${b.name}"><code>${callSignature(b)}</code></a></td>
          <td>${KIND_LABEL[b.kind]}</td><td>${b.cost}</td><td>${esc(b.group ?? '')}</td><td>${esc(b.doc ?? '')}</td></tr>`)
    .join('');
}

/** The rows of the constants table: `docs` says what each means (the unit host's list by default); host names it does not describe follow. */
export function constantRows(host: FlowHost = FLOW_HOST, docs: readonly (readonly [string, number, string])[] = host === FLOW_HOST ? SCRIPT_CONSTANT_DOCS : []): string {
  const rows = docs.filter(([n]) => host.constants.has(n));
  const known = new Set(rows.map(([n]) => n));
  const extra = [...host.constants].filter(([n]) => !known.has(n)).map(([n, v]) => [n, v, ''] as const);
  return [...rows, ...extra].map(([n, v, d]) => `<tr><td><code>${n}</code></td><td>${v}</td><td>${esc(d)}</td></tr>`).join('');
}
