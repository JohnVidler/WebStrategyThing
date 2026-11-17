/**
 * Undo and redo over whole-document snapshots. Documents are never changed in place (every edit makes a new object that
 * shares what did not change), so a snapshot is a reference and undo returns exactly the earlier document. One step per
 * drag: the editor pushes the document as it was before the stroke began, when the stroke ends.
 */
export class History<T> {
  private readonly past: T[] = [];
  private future: T[] = [];

  constructor(private readonly limit = 100) {}

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Records `before`, the document as it was before a change; a new change forgets what could have been redone. */
  push(before: T): void {
    this.past.push(before);
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
  }

  /** The document to go back to (and keeps `current` for redo), or undefined if there is nothing to undo. */
  undo(current: T): T | undefined {
    const back = this.past.pop();
    if (back === undefined) return undefined;
    this.future.push(current);
    return back;
  }

  redo(current: T): T | undefined {
    const next = this.future.pop();
    if (next === undefined) return undefined;
    this.past.push(current);
    return next;
  }

  clear(): void {
    this.past.length = 0;
    this.future = [];
  }
}
