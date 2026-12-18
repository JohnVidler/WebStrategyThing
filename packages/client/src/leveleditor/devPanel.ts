import { parseLevel, serialiseLevel, type LevelDoc } from '@wst/engine';
import { devButton, devOut, devPanel, devRow } from '../devPanel';
import { newLevel } from './doc';
import { everythingLevel } from './devSample';
import { setScript } from './missionScript';
import { addMarker } from './objects';
import { addString } from './strings';

/**
 * A small "Dev" panel in the level editor (the editor is dev-only, so this is too): load a sample level, load a sample trigger script, jump to the
 * Test tab, and look at the raw level JSON with the parser's warnings. The document helpers are pure (tested); the panel is thin DOM.
 */

/** A script that uses one marker and one string, both of which `withSampleScript` adds, so it compiles with no problems. */
export const SAMPLE_SCRIPT = `// Dev sample: when the mission starts, say a line and point at the rally marker.
on(Start, () => {
  say(S_HELLO);
  poi(MK_RALLY);
});
`;

/** The level with the sample script, and the marker and string it names (existing ones of those names are kept). */
export function withSampleScript(doc: LevelDoc): LevelDoc {
  let next = addMarker(doc, Math.min(10, doc.terrain.width - 1), Math.min(10, doc.terrain.height - 1), 'Rally');
  next = addString(next, 'hello', 'Command', 'Welcome to the sample level.');
  return setScript(next, SAMPLE_SCRIPT);
}

/** A new small level that has the sample script. */
export const sampleLevel = (): LevelDoc => withSampleScript(newLevel(48, 40, 'Dev sample level'));

export const JSON_VIEW_LIMIT = 30_000;

/** The level as a file would hold it (cut at `JSON_VIEW_LIMIT` characters, with a note) and what the parser says about reading that text back, plus the warnings the file had when it was opened. */
export function rawView(doc: LevelDoc, openWarnings: readonly string[]): { json: string; parser: string[] } {
  const text = serialiseLevel(doc);
  let parser: string[];
  try {
    const parsed = parseLevel(JSON.parse(text));
    parser = [...parsed.errors.map((e) => `error: ${e}`), ...parsed.warnings.map((w) => `warning: ${w}`)];
  } catch (err) {
    parser = [`The text is not JSON: ${err instanceof Error ? err.message : String(err)}`];
  }
  parser.push(...openWarnings.map((w) => `when opened: ${w}`));
  return { json: text.length > JSON_VIEW_LIMIT ? `${text.slice(0, JSON_VIEW_LIMIT)}\n… (${text.length - JSON_VIEW_LIMIT} more characters)` : text, parser };
}

export interface EditorDevHost {
  doc(): LevelDoc;
  /** The warnings the parser gave when the level was opened. */
  warnings(): readonly string[];
  dirty(): boolean;
  /** Replaces the document with a new one (as New does). */
  load(doc: LevelDoc): void;
  /** An undoable edit of the open document. */
  commit(doc: LevelDoc): void;
  setTab(tab: 'test'): void;
}

/** Puts the panel in the editor's root (bottom right, collapsed). */
export function mountEditorDev(root: HTMLElement, host: EditorDevHost): void {
  const holder = document.createElement('div');
  holder.id = 'le-dev';
  holder.append(
    devPanel('level editor', (body) => {
      const out = devOut();
      const warnings = devOut();
      const show = () => {
        const v = rawView(host.doc(), host.warnings());
        out.textContent = v.json;
        warnings.textContent = v.parser.length ? v.parser.join('\n') : 'The parser had nothing to say.';
      };
      body.append(
        devRow(
          devButton('Load sample level', () => {
            if (host.dirty() && !confirm('Replace the open level with the sample? Unsaved changes are lost.')) return;
            host.load(sampleLevel());
          }),
          devButton('Load sample level with everything', () => {
            if (host.dirty() && !confirm('Replace the open level with the sample? Unsaved changes are lost.')) return;
            host.load(everythingLevel());
          }, 'Three factions with colours, regions, markers, a speaker table, strings, objectives, part limits and triggers using comms, hints, a choice, points of interest, highlights, cues and music'),
          devButton('Load sample trigger script', () => host.commit(withSampleScript(host.doc())), 'Replaces this level’s script with a small one and adds the marker and string it uses (undoable)'),
          devButton('Go to Test tab', () => host.setTab('test')),
        ),
        devRow(devButton('Show level JSON and parser warnings', show, 'A snapshot of the document as a file would hold it, and what reading it back says')),
        warnings,
        out,
      );
    }),
  );
  root.append(holder);
}
