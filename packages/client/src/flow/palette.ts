import { hostBlocks, hostEvents, type BinOp, type FlowHost } from '@wst/engine';
import type { PaletteItem } from './components';
import { OP_TITLE } from './graphModel';

/** What the palette offers: everything a program can contain. */
export function paletteItems(host: FlowHost, vars: readonly string[], existing: ReadonlySet<string>, own: readonly string[] = [], blocksUsed: ReadonlySet<string> = new Set()): PaletteItem[] {
  const items: PaletteItem[] = [];
  const events = hostEvents(host);
  for (const b of hostBlocks(host).defs) {
    items.push({ id: `bl:${b.name}`, label: b.name, group: 'Blocks', kind: 'block', doc: b.doc, disabled: blocksUsed.has(b.name) ? `${b.name} is already in the program` : undefined });
  }
  for (const e of events.defs) {
    items.push({
      id: `ev:${e.name}`, label: e.name, group: 'Events', kind: 'event', doc: e.doc,
      disabled: !e.multi && existing.has(e.name) ? `A class can only have one ${e.name} block` : undefined,
    });
  }
  for (const name of own) {
    items.push(
      { id: `ev:${name}`, label: `on ${name}`, group: 'Your events', kind: 'event', doc: `A block that runs when this unit raises ${name}` },
      { id: `st:emit:${name}`, label: `emit ${name}`, group: 'Your events', kind: 'action', doc: `Raises ${name} for this unit's blocks` },
    );
  }
  if (events.custom) {
    items.push(
      { id: 'ev:new', label: 'New event block…', group: 'Your events', kind: 'event', doc: 'A block for an event of your own, raised with emit' },
      { id: 'st:emit:new', label: 'emit (new event)', group: 'Your events', kind: 'action', doc: 'Raises an event of your own' },
    );
  }
  items.push(
    { id: 'st:if', label: 'Branch (if)', group: 'Flow', kind: 'flow', doc: 'Runs one of two chains, then continues' },
    { id: 'st:while', label: 'While loop', group: 'Flow', kind: 'flow', doc: 'Repeats a chain while a condition holds' },
    { id: 'st:set', label: 'Set variable', group: 'Flow', kind: 'flow', doc: 'Assigns a variable', disabled: vars.length ? undefined : 'Add a variable first' },
    { id: 'st:note', label: 'Note', group: 'Flow', kind: 'note', doc: 'A comment' },
  );
  const callGroups: Record<string, string> = { action: 'Actions', config: 'Runtime settings', query: 'Queries' };
  for (const b of host.api) {
    if (b.kind === 'query') {
      items.push({ id: `ex:call:${b.name}`, label: `${b.name}(${(b.args ?? []).join(', ')})`, group: callGroups.query, kind: 'query', doc: b.doc ?? '' });
    } else {
      items.push({ id: `st:call:${b.name}`, label: `${b.kind === 'config' ? 'config.' : ''}${b.name}(${(b.args ?? []).join(', ')})`, group: callGroups[b.kind], kind: b.kind, doc: b.doc ?? '' });
    }
  }
  const math: [string, readonly BinOp[]][] = [
    ['Maths', ['+', '-', '*', '/', '%']],
    ['Compare', ['==', '!=', '<', '<=', '>', '>=']],
    ['Logic', ['&&', '||', '&', '|']],
  ];
  for (const [group, ops] of math) for (const op of ops) items.push({ id: `ex:bin:${op}`, label: OP_TITLE[op] ?? op, group, kind: 'logic', doc: `Operator ${op}` });
  items.push(
    { id: 'ex:un:!', label: 'NOT', group: 'Logic', kind: 'logic', doc: 'Logical not' },
    { id: 'ex:un:-', label: 'Negate', group: 'Maths', kind: 'logic', doc: 'Negative of a number' },
    { id: 'ex:cond', label: 'Select', group: 'Logic', kind: 'logic', doc: 'Picks one of two values' },
  );
  for (const v of vars) items.push({ id: `ex:var:${v}`, label: `Get ${v}`, group: 'Variables', kind: 'variable', doc: `Reads the variable ${v}` });
  return items;
}
