import { addDestroyedTrigger, duplicateNearby, placeAt, scriptRefs, selectAllOf } from './itemEdits';
import type { MenuAct } from './contextMenu';
import { deleteItems, type Item } from './objects';
import { openFactionDialog, openProperties, openRename, openRenameClass, type DialogCtx } from './propertyDialogs';

/** What the menu's actions need from the editor, on top of what the dialogs need. */
export interface MenuCtx extends DialogCtx {
  owner(): number;
  amount(): number;
  /** Puts the items in the copy buffer (the same one Ctrl+C fills). */
  copy(items: Item[]): void;
  /** Pastes the buffer with its top-left corner on the tile. */
  paste(x: number, y: number): void;
  select(items: Item[]): void;
  confirm(html: string, yes: string): Promise<boolean>;
  centre(x: number, y: number): void;
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Runs a chosen menu entry on its targets (what `menuTargets` gave) with the tile the pointer was on. Each document change is one commit, so one undo step. */
export async function runMenuAct(ctx: MenuCtx, act: MenuAct, targets: Item[], tile: { x: number; y: number }): Promise<void> {
  const doc = ctx.doc();
  switch (act.t) {
    case 'properties':
      return openProperties(ctx, targets);
    case 'rename':
      return targets[0] ? openRename(ctx, targets[0]) : undefined;
    case 'renameClass': {
      const o = targets[0]?.kind === 'object' ? doc.objects[targets[0].i] : undefined;
      return o?.type === 'unit' ? openRenameClass(ctx, o.class) : undefined;
    }
    case 'duplicate': {
      const r = duplicateNearby(doc, targets);
      if (r.error) return ctx.notice(r.error);
      if (r.doc !== doc) ctx.commitWith(r.doc, r.items);
      return;
    }
    case 'copy':
      ctx.copy(targets);
      return ctx.notice(`Copied ${targets.length} thing${targets.length === 1 ? '' : 's'}. Right-click empty ground and choose Paste here.`, true);
    case 'delete': {
      const refs = scriptRefs(doc, targets);
      if (refs.length) {
        const list = refs.map((r) => `<code>${esc(r.constant)}</code> (${r.uses} use${r.uses === 1 ? '' : 's'})`).join(', ');
        if (!(await ctx.confirm(`<p>The mission script uses ${list}. Deleting leaves those names pointing at nothing, and the Problems list will say so. Delete anyway? (Undo brings it back.)</p>`, 'Delete'))) return;
      }
      const latest = ctx.doc();
      return ctx.commitWith(deleteItems(latest, targets), []);
    }
    case 'selectKind':
    case 'selectOwner': {
      if (!targets[0]) return;
      const items = selectAllOf(doc, targets[0], act.t === 'selectKind' ? 'kind' : 'owner');
      ctx.select(items);
      return ctx.notice(`${items.length} selected.`, true);
    }
    case 'copyConstant': {
      try {
        await navigator.clipboard.writeText(act.text);
        return ctx.notice(`Copied ${act.text}.`, true);
      } catch {
        return ctx.notice(`The browser would not copy to the clipboard. The constant is ${act.text}.`);
      }
    }
    case 'makeTrigger': {
      const it = targets[0];
      if (!it || it.kind !== 'object') return;
      const r = addDestroyedTrigger(doc, it.i);
      if (r.error) return ctx.notice(r.error);
      ctx.commitWith(r.doc, ctx.selection());
      return ctx.notice('A trigger that fires when it is destroyed was added on the Triggers tab.', true);
    }
    case 'paste':
      return ctx.paste(tile.x, tile.y);
    case 'place': {
      const r = placeAt(doc, act.what, ctx.owner(), tile.x, tile.y, ctx.amount());
      if (r.error || !r.item) return ctx.notice(r.error ?? 'Nothing was placed.');
      return ctx.commitWith(r.doc, [r.item]);
    }
    case 'faction':
      return openFactionDialog(ctx, act.slot);
    case 'showStart': {
      const f = doc.factions.find((q) => q.slot === act.slot);
      if (f && f.start.type !== 'none') ctx.centre(f.start.x + 0.5, f.start.y + 0.5);
      return;
    }
  }
}
