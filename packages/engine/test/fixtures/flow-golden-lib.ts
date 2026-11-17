import * as content from '../../src';
import { BLOCKS, compileProgram, FLOW_HOST, parseDoc, parseText, printText, serialize, type ClassTemplate, type FlowProgram } from '../../src';

/** Fingerprints of every built-in unit program: see flow-host-golden.test.ts. */

/** FNV-1a over the JSON text, as 8 hex digits (twice, with two seeds, to make collisions a non-issue). */
export function hash(v: unknown): string {
  const s = JSON.stringify(v);
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b + c, 0x5bd1e995) >>> 0;
    b ^= b >>> 15;
  }
  return a.toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

function fingerprint(p: FlowProgram): Record<string, string> {
  return {
    code: hash(Array.from(p.code)),
    vars: hash([p.varNames, Array.from(p.varInit), p.nLocals, p.slots, p.memory]),
    handlers: hash(p.handlers.map((h) => [h.index, h.event.id, h.event.name, h.config, h.entry, h.params, h.id])),
    byEvent: hash(p.byEvent.map((l) => (l ? Array.from(l) : null))),
    tables: hash([p.tables.map((t) => Array.from(t)), p.tableHandler]),
    strings: hash([p.strings, p.templates, p.stmtIds, p.blockNames]),
    ui: hash([p.buttons, p.controls]),
  };
}

export function builtInPrograms(): Record<string, string> {
  const out: Record<string, string> = {};
  const seen = new Set<string>();
  for (const [key, v] of Object.entries(content as Record<string, unknown>)) {
    const list = (Array.isArray(v) ? v : [v]) as Partial<ClassTemplate>[];
    list.forEach((c, i) => {
      if (!c || typeof c !== 'object' || typeof c.name !== 'string' || typeof c.program !== 'string' || !Array.isArray(c.parts)) return;
      if (!c.program || seen.has(c.program)) return;
      seen.add(c.program);
      out[`${key}${Array.isArray(v) ? `[${i}]` : ''}:${c.name}`] = c.program;
    });
  }
  for (const b of BLOCKS) out[`block:${b.name}`] = serialize(parseText(`use(${b.name});`, FLOW_HOST).doc);
  return out;
}

export function computeGolden(): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  const all = builtInPrograms();
  for (const id of Object.keys(all).sort()) {
    const source = all[id];
    const fp = fingerprint(compileProgram(source, FLOW_HOST));
    const text = printText(parseDoc(source), FLOW_HOST);
    fp.text = hash(text);
    fp.roundtrip = hash(printText(parseText(text, FLOW_HOST).doc, FLOW_HOST));
    out[id] = fp;
  }
  return out;
}
