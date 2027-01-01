/**
 * A campaign level's briefing held in a room of the mothership: the same words and choices as the plain screen in
 * `campaignMenu.ts`, which loads this when it is needed (`rooms.ts` says for which campaigns). Every screen shows the
 * static: portraits and the level's picture are left out until there are characters to show.
 */
import { briefingBlocks, type CampaignInfo, type CampaignLevelInfo } from '@wst/engine';
import { reduceMotion } from '../settings';
import type { LayoutName } from './layouts';
import { BriefingStage } from './stage';

export interface RoomBriefing {
  readonly layout: LayoutName;
  readonly campaign: CampaignInfo;
  readonly level: CampaignLevelInfo;
  readonly index: number;
  /** The menu, hidden while the room covers it so that nothing behind it keeps drawing. */
  readonly menu: HTMLElement | null;
  back(): void;
  begin(): void;
  /** Left out when the mission cannot be skipped. */
  readonly skip?: () => void;
  /** Fills in the "Your designs" choice. */
  designs(box: HTMLElement): void;
  /** Dev builds only: fills the dev corner. */
  readonly dev?: (host: HTMLElement) => void;
}

const FADE_MS = 400;

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  el.append(...children);
  return el;
}
function button(label: string, sound: string, press: () => void, className = ''): HTMLButtonElement {
  const el = make('button', className, label);
  el.type = 'button';
  el.dataset.sound = sound;
  el.onclick = press;
  return el;
}
const fadeIn = (el: HTMLElement): void => {
  if (!reduceMotion()) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: 'ease-out' });
};

/** Opens the room over the whole window. Returns what closes it again. */
export function openBriefingRoom(o: RoomBriefing): () => void {
  const { level, campaign } = o, { title, story, objectives, tips } = level.briefing;
  const stage = new BriefingStage(o.layout);
  const { screens, objectives: left, actions } = stage.layout;
  stage.el.classList.add('over');
  stage.el.setAttribute('role', 'region');
  stage.el.setAttribute('aria-label', title);

  // A screen for each speaker the story names, and the rest waiting with no name.
  const cast = [...new Set(briefingBlocks(story, level.speakers).flatMap((b) => (b.speaker ? [b.speaker] : [])))];
  screens.forEach((place, i) => (cast[i] ? stage.screen(cast[i], place) : stage.screen(`waiting ${i}`, place, { label: '' })));

  const goals = make('div', 'scroll');
  if (objectives.length) goals.append(make('h3', '', 'Objectives'), make('ul', '', ...objectives.map((t) => make('li', '', t))));
  goals.append(...tips.map((t) => make('p', 'tip', t)));
  const designs = make('div', 'scroll designs');
  const row = make('div', 'row', button('Begin mission', 'ui.confirm', () => (stage.skip(), o.begin()), 'primary'));
  if (o.skip) row.append(button('Skip this mission', 'menu.click', o.skip, 'lesser'));
  if (actions) {
    stage.panel('objectives', left, goals);
    stage.panel('actions', { ...actions, y: left.y, h: left.h }, designs, row); // as tall as the objectives, to hold the designs
  } else {
    stage.panel('objectives', left, make('div', 'columns', goals, designs), row);
  }

  const size = `${level.width} × ${level.height}`;
  const where = [`Level ${o.index + 1} of ${campaign.levels.length}`, ...(level.name === title ? [] : [level.name]), size].join(' · ');
  stage.add(make('div', 'brief-head', button(`← ${campaign.name}`, 'menu.back', o.back), make('b', '', title), make('span', '', where)));
  if (o.dev) {
    const corner = make('div', 'brief-dev');
    stage.el.append(corner);
    o.dev(corner);
  }

  document.body.append(stage.el);
  if (o.menu) o.menu.hidden = true;
  fadeIn(stage.el);
  o.designs(designs);
  let closed = false;
  void stage.open().then(() => {
    if (closed) return;
    fadeIn(stage.view);
    stage.play();
    stage.tell(story, level.speakers);
  });
  return () => {
    if (closed) return;
    closed = true;
    stage.close();
    if (o.menu) o.menu.hidden = false;
  };
}
