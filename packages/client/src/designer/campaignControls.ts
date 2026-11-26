import type { Blueprint } from '@wst/engine';
import { esc, type CampaignDesignActions } from './shared';

/**
 * The Designer's campaign controls (only in a campaign match): footer buttons for the two save targets
 * and the library picker, and the "not available in this mission" list for the library view.
 */
export class CampaignControls {
  readonly buttons: HTMLButtonElement[];
  private readonly forCampaign: HTMLButtonElement;
  private readonly toLibrary: HTMLButtonElement;

  constructor(
    private readonly actions: CampaignDesignActions,
    private readonly selected: () => Blueprint | undefined,
  ) {
    const make = (role: string, label: string, title: string, click: () => void) => {
      const b = document.createElement('button');
      b.dataset.role = role;
      b.textContent = label;
      b.title = title;
      b.dataset.sound = 'menu.click';
      b.onclick = click;
      return b;
    };
    this.forCampaign = make('campaign-save', 'Save for this campaign', 'Keep your designs for every level of this campaign (this also happens by itself)', () => this.actions.saveForCampaign());
    this.toLibrary = make('campaign-library', 'Save to my library', 'Save a copy of this class in your library; it joins your multiplayer deck only if you add it there', () => {
      const bp = this.selected();
      if (bp) void this.actions.saveToLibrary(bp.id);
    });
    this.buttons = [this.forCampaign, this.toLibrary];
  }

  /** Shows "Save to my library" for a class the player owns (a mission class given to them included). */
  update(): void {
    const bp = this.selected();
    this.toLibrary.hidden = !bp;
  }
}

/**
 * The campaign's part of the library view: a "Bring from my library…" button, then (when something is parked) the
 * "Not available in this mission" list with a Move to my library button per design.
 */
export function campaignSection(actions: CampaignDesignActions): HTMLElement {
  const section = document.createElement('section');
  section.className = 'library-section library-campaign';
  const bring = document.createElement('button');
  bring.className = 'campaign-bring';
  bring.textContent = 'Bring from my library…';
  bring.title = 'Copy designs from your library into this campaign (your library keeps its own)';
  bring.dataset.sound = 'menu.click';
  bring.onclick = () => void actions.bringFromLibrary();
  section.appendChild(bring);
  const parked = actions.parked();
  if (!parked.length) return section;
  const head = document.createElement('div');
  head.className = 'library-parked';
  head.innerHTML = `<h3>Not available in this mission · ${parked.length}</h3>
    <p class="muted">These campaign designs are kept for later levels. Move one to your library to take it out of this campaign.</p>`;
  const list = document.createElement('ul');
  list.className = 'parked-list';
  for (const p of parked) {
    const li = document.createElement('li');
    li.innerHTML = `<b>${esc(p.name)}</b> <small class="muted">${esc(p.reason)}</small>`;
    const move = document.createElement('button');
    move.textContent = 'Move to my library';
    move.title = 'Take it out of this campaign and keep it in your library';
    move.dataset.sound = 'menu.click';
    move.onclick = () => actions.moveToLibrary(p.name);
    li.appendChild(move);
    list.appendChild(li);
  }
  head.appendChild(list);
  section.appendChild(head);
  return section;
}
