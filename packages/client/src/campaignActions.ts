import { CAMPAIGN_ID, PARTS, type DesignEntry } from '@wst/engine';
import { bringFromLibrary, campaignDeck, libraryClash, libraryNow, moveToLibrary, saveToLibrary } from './campaignDesigns';
import { dialog, type DesignStore } from './designs';
import { openLibraryPicker, pickerRows } from './designer/libraryPicker';
import { esc, type CampaignDesignActions } from './designer/shared';
import { campaignStore, LIBRARY_STORE, type StoreKey } from './designStores';
import type { ClientState } from './state';

/** The saved set a match plays with: a campaign level its campaign's store, anything else the library. */
export function matchStore(mode: string, campaignId: string): StoreKey {
  return mode === 'campaign' && CAMPAIGN_ID.test(campaignId) ? campaignStore(campaignId) : LIBRARY_STORE;
}

/** Why the mission being played does not allow a saved design, judged from what the match holds (limits, held-back starters, its own class names). */
export function matchRefusal(state: ClientState, d: Pick<DesignEntry, 'name' | 'parts'>): string | undefined {
  const mine = state.blueprints.ownedBy(state.myId);
  if (mine.some((b) => b.origin === 'level' && b.name === d.name)) return 'This mission has a class with this name';
  const bad = state.blueprints.forbiddenPart(state.myId, d.parts);
  if (bad) return `${PARTS[bad]?.name ?? bad} is not available in this mission`;
  const held = mine.find((b) => b.origin !== 'level' && b.name === d.name && b.retired && state.blueprints.refuseRestore(b));
  return held ? state.blueprints.refuseRestore(held) : undefined;
}

/** What the Designer's campaign controls do, in a campaign match. Nothing reaches the library unless the player asks. */
export function campaignActions(opts: {
  readonly state: ClientState;
  readonly designs: DesignStore;
  readonly campaign: string;
  readonly notify: (text: string, ok: boolean) => void;
  /** Called after the campaign deck changed, so the Designer can redraw. */
  readonly changed: () => void;
}): CampaignDesignActions {
  const { state, designs, campaign, notify, changed } = opts;
  return {
    saveForCampaign() {
      const ok = designs.flush();
      notify(ok ? 'Saved for this campaign.' : 'Could not save for this campaign (the browser would not store it).', ok);
    },
    async saveToLibrary(blueprint) {
      const bp = state.blueprints.get(blueprint);
      if (!bp || bp.owner !== state.myId) return; // only the player's own classes: no other faction's design is ever copied
      const entry: DesignEntry = { name: bp.name, parts: [...bp.parts], program: state.programs.get(bp.id) ?? '', retired: false };
      if (libraryClash(entry)) {
        const { value } = await dialog('Replace the design in your library?', `<p>Your library already has a different design called <b>${esc(bp.name)}</b>.</p>`, [
          { label: 'Keep the library one', value: 'cancel' },
          { label: 'Replace it', value: 'replace', kind: 'danger' },
        ]);
        if (value !== 'replace') return;
      }
      if (saveToLibrary(entry)) notify(`Saved ${bp.name} to your library.`, true);
      else notify('Could not save to your library.', false);
    },
    async bringFromLibrary() {
      const have = new Set(campaignDeck(campaign).list().map((d) => d.name));
      const names = await openLibraryPicker(pickerRows(libraryNow().list(), (d) => matchRefusal(state, d), have));
      if (!names?.length) return;
      const { brought, refused } = bringFromLibrary(campaign, names);
      if (brought.length) designs.bring(brought);
      notify(brought.length ? `Brought ${brought.length} design${brought.length === 1 ? '' : 's'} from your library.` : 'Nothing was brought.', refused.length === 0);
      changed();
    },
    parked() {
      const out: { name: string; reason: string }[] = [];
      for (const d of campaignDeck(campaign).list()) if (designs.unavailable.includes(d.name)) out.push({ name: d.name, reason: 'Not available in this mission' });
      return out;
    },
    moveToLibrary(name) {
      const kept = moveToLibrary(campaign, name);
      if (kept === undefined) notify(`Could not move ${name} to your library.`, false);
      else notify(kept === name ? `Moved ${name} to your library.` : `Moved to your library as ${kept}: it already had a different ${name}.`, true);
      changed();
    },
  };
}
