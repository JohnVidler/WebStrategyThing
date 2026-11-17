import { parseLevel, serialiseLevel, type LevelDoc } from '@wst/engine';

/**
 * Where levels come from and go to. The editor talks only to this interface, so a store that reads and writes the repo's
 * `campaigns/` folder through the dev server can be added later without reshaping the editor. The first store is the
 * file store: Open file and Download, through the engine's parser and the one serialiser.
 */

export interface LevelRef {
  /** Opaque to the editor; the store gives it out and takes it back. */
  readonly id: string;
  readonly name: string;
}

export interface OpenedLevel {
  readonly ref: LevelRef;
  readonly doc: LevelDoc;
  /** What the parser said that is worth showing: dropped parts, and the like. */
  readonly warnings: string[];
}

export interface LevelStore {
  /** A short name for the status line ("Files", later "Campaigns folder"). */
  readonly label: string;
  list(): Promise<LevelRef[]>;
  /** Rejects with a message for the person when the level cannot be opened (the parser's errors). */
  open(id: string): Promise<OpenedLevel>;
  /** Writes the document under an existing id. */
  save(id: string, doc: LevelDoc): Promise<LevelRef>;
  /** Writes a new level and gives it an id. */
  create(doc: LevelDoc): Promise<LevelRef>;
}

/** Reads level-file text: the parser's verdict as a result, or a rejection naming the errors. */
export function readLevelText(text: string): { doc: LevelDoc; warnings: string[] } {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('That file is not JSON, so it cannot be a level.');
  }
  const parsed = parseLevel(json);
  if (!parsed.doc) throw new Error(parsed.errors.join(' ') || 'That file is not a level.');
  return { doc: parsed.doc, warnings: parsed.warnings };
}

/** A file name for a level: its name, lower case, with anything but letters, digits and dashes turned into dashes. */
export function fileNameOf(doc: LevelDoc): string {
  const stem = doc.meta.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${stem || 'level'}.json`;
}

/** The side of the file store that touches the browser: how text is read from a picked file and handed to the person as a download. Injected so the store is testable. */
export interface FileHost {
  download(name: string, text: string): void;
}

/**
 * Open file and Download. The levels it has seen this session (opened or downloaded) are remembered in memory so `list`
 * and `open` work as for any store; nothing is kept between page loads (the draft does that).
 */
export class FileStore implements LevelStore {
  readonly label = 'File';
  private readonly seen = new Map<string, { name: string; text: string }>();
  private counter = 0;

  constructor(private readonly host: FileHost) {}

  async list(): Promise<LevelRef[]> {
    return [...this.seen].map(([id, v]) => ({ id, name: v.name }));
  }

  async open(id: string): Promise<OpenedLevel> {
    const have = this.seen.get(id);
    if (!have) throw new Error('That level is not open any more.');
    const { doc, warnings } = readLevelText(have.text);
    return { ref: { id, name: doc.meta.name }, doc, warnings };
  }

  /** Reads a level the person picked from disk. */
  async openText(fileName: string, text: string): Promise<OpenedLevel> {
    const { doc, warnings } = readLevelText(text);
    const id = `file:${++this.counter}:${fileName}`;
    this.seen.set(id, { name: doc.meta.name, text });
    return { ref: { id, name: doc.meta.name }, doc, warnings };
  }

  async save(id: string, doc: LevelDoc): Promise<LevelRef> {
    const text = serialiseLevel(doc);
    this.host.download(fileNameOf(doc), text);
    this.seen.set(id, { name: doc.meta.name, text });
    return { id, name: doc.meta.name };
  }

  async create(doc: LevelDoc): Promise<LevelRef> {
    return this.save(`file:${++this.counter}:new`, doc);
  }
}

/** The browser's download: a temporary link to a Blob. */
export const browserFileHost: FileHost = {
  download(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
};
