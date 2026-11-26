import { MAX_UNITS_PER_PLAYER, setLightRange, setStartSky, setTimeOfDay, setUnitCap, type LevelCondition, type LevelDoc, type LevelLock } from '@wst/engine';
import { groupedParts } from '../designer/partGroups';
import {
  allPartIds,
  classUsage,
  CONDITION_KINDS,
  conditionNames,
  conditionOfKind,
  limitProblems,
  MAX_SKY_WEIGHT,
  isNaturalSky,
  partKind,
  patchClass,
  playerSlot,
  rangeOf,
  removeClass,
  reseed,
  setCondition,
  setFog,
  setLimitIds,
  setLimitOn,
  setNaturalSky,
  setRange,
  setSeed,
  setSkyWeights,
  setSpellSeconds,
  SKY_CHOICES,
  skyWeights,
  SPELL_RANGE,
  STARTER_CHOICES,
  timeLabel,
  type ConditionKind,
  type LimitKind,
} from './rules';

/**
 * The Level rules tab: level settings (weather, time of day, light, fog, seed, victory and defeat, unit cap), the level's classes
 * and the player's part limits. Thin DOM over the tested edits in `rules.ts` and the engine's `settings.ts`: it draws itself into
 * an element, wires its events by delegation and commits each change as one undo step (a slider on release, not on every move).
 * The editor draws it again after every commit, so it keeps the focused control by its `data-fk` key.
 */

export interface RulesCtx {
  doc(): LevelDoc;
  /** Commits `next` as one undo step. */
  commit(next: LevelDoc): void;
  notice(text: string): void;
  confirm(html: string, yes: string): Promise<boolean>;
  /** Opens the designer on a level class, or on a new design for `null`. */
  editClass(name: string | null): void;
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const LOCK_LABELS: Record<LevelLock, string> = {
  none: 'Nothing locked',
  design: 'Parts fixed',
  script: 'Program read-only',
  both: 'Parts fixed and program read-only',
};

/** A two-ended slider: two range inputs laid over each other, one value readout. */
const dual = (key: string, lo: number, hi: number, max: number, label: string, unit = ''): string =>
  `<div class="le-setting"><span>${label}</span><div class="le-dualwrap"><div class="le-dual" data-dual="${key}"><input type="range" min="0" max="${max}" value="${lo}" data-fk="${key}:a" aria-label="${label}, lowest" /><input type="range" min="0" max="${max}" value="${hi}" data-fk="${key}:b" aria-label="${label}, highest" /></div><output>${lo} to ${hi}${unit}</output></div></div>`;

const check = (fk: string, label: string, on: boolean, title = '', disabled = false): string =>
  `<label class="le-check"${title ? ` title="${esc(title)}"` : ''}><input type="checkbox" data-fk="${esc(fk)}"${on ? ' checked' : ''}${disabled ? ' disabled' : ''} /> ${label}</label>`;

export function renderRulesPage(el: HTMLElement, ctx: RulesCtx): void {
  const active = document.activeElement;
  const key = active instanceof HTMLElement && el.contains(active) ? active.dataset.fk : undefined;
  draw(el, ctx);
  if (key) [...el.querySelectorAll<HTMLElement>('[data-fk]')].find((e) => e.dataset.fk === key)?.focus();
}

function conditionHtml(doc: LevelDoc, which: 'victory' | 'defeat'): string {
  const cond = doc[which];
  const names = conditionNames(doc);
  const kinds = CONDITION_KINDS.map((k) => `<option value="${k.id}"${k.id === cond.type ? ' selected' : ''}>${k.label}</option>`).join('');
  const about = CONDITION_KINDS.find((k) => k.id === cond.type)![which];
  let param = '';
  if (cond.type === 'survive') param = `<label class="le-setting"><span>Time (seconds)</span><input type="number" min="1" max="86400" value="${cond.seconds}" data-fk="${which}:seconds" /></label>`;
  else if (cond.type === 'reach-region')
    param = `<label class="le-setting"><span>Region</span><select data-fk="${which}:region">${names.regions.map((r) => `<option${r === cond.region ? ' selected' : ''}>${esc(r)}</option>`).join('')}${names.regions.includes(cond.region) ? '' : `<option selected>${esc(cond.region)} (missing)</option>`}</select></label>`;
  else if (cond.type === 'destroy-named')
    param = `<div class="le-setting"><span>Objects</span><div class="le-namelist">${
      names.objects.length ? names.objects.map((n) => check(`${which}:name:${n}`, esc(n), cond.names.includes(n))).join('') : '<span class="muted">No unit or building has a name yet: name one in the inspector.</span>'
    }</div></div>`;
  return `<div class="le-subsection"><h4>${which === 'victory' ? 'Victory' : 'Defeat'}</h4>
    <label class="le-setting"><span>When</span><select data-fk="${which}:kind">${kinds}</select></label>${param}<p class="le-hint">${esc(about)}</p></div>`;
}

function classesHtml(doc: LevelDoc): string {
  const player = playerSlot(doc);
  const rows = doc.classes.map((c) => {
    const given = player !== undefined && c.owners.includes(player);
    const placed = classUsage(doc, c.name);
    const owners = doc.factions.map((f) => check(`own:${c.name}:${f.slot}`, `<i class="le-dot" style="background:#${f.colour.toString(16).padStart(6, '0')}"></i>${esc(f.name)}`, c.owners.includes(f.slot), `${f.name} has this class`)).join('');
    return `<details class="le-faction" data-class="${esc(c.name)}"><summary><b>${esc(c.name)}</b> <span class="muted">${c.parts.length} parts${placed ? `, ${placed} placed` : ''}${c.required ? ', required' : c.playerMay ? ', player may produce' : ''}${c.lock !== 'none' ? `, ${LOCK_LABELS[c.lock].toLowerCase()}` : ''}</span></summary>
      <div class="le-fields">
        <div class="le-setting"><span>Owned by</span><div class="le-namelist">${owners}</div></div>
        ${check(`may:${c.name}`, 'The player may produce it', c.playerMay, given ? 'The player can build or train this class' : 'Only when the player owns the class', !given)}
        ${check(`req:${c.name}`, 'Required: always available to the player', c.required, given ? 'Always there, and cannot be removed or replaced by the player' : 'Only when the player owns the class', !given)}
        <label class="le-setting"><span>Lock</span><select data-fk="lock:${esc(c.name)}">${(Object.keys(LOCK_LABELS) as LevelLock[]).map((l) => `<option value="${l}"${l === c.lock ? ' selected' : ''}>${LOCK_LABELS[l]}</option>`).join('')}</select></label>
        <div class="le-row"><button data-act="edit" data-name="${esc(c.name)}" data-fk="edit:${esc(c.name)}">Edit in the designer</button><button data-act="remove" data-name="${esc(c.name)}" class="le-danger" data-fk="del:${esc(c.name)}">Remove</button></div>
      </div></details>`;
  });
  return rows.join('') || '<p class="le-empty">No classes of its own. Starter classes need none; add one for an enemy, a story building or a unit given to the player.</p>';
}

function limitsHtml(doc: LevelDoc): string {
  const limits = doc.limits ?? {};
  const kindBlock = (kind: 'chassis' | 'modules'): string => {
    const list = limits[kind];
    const head = check(`lim:${kind}`, kind === 'chassis' ? 'Limit the bodies and frames the player may use' : 'Limit the modules the player may use', list !== undefined);
    if (!list) return `<div class="le-subsection">${head}<p class="le-hint">${kind === 'chassis' ? 'Off: every chassis and frame is allowed.' : 'Off: every module is allowed.'}</p></div>`;
    const groups = groupedParts()
      .map((g) => ({ title: g.title, parts: g.parts.filter((p) => partKind(p.id) === kind) }))
      .filter((g) => g.parts.length);
    return `<div class="le-subsection">${head}<p class="le-hint">${list.length} of ${allPartIds(kind).length} allowed.</p>${groups
      .map(
        (g) => `<fieldset class="le-group"><legend>${esc(g.title)} <button data-act="group" data-kind="${kind}" data-ids="${g.parts.map((p) => p.id).join(',')}" data-on="1" data-fk="all:${kind}:${esc(g.title)}">all</button> <button data-act="group" data-kind="${kind}" data-ids="${g.parts.map((p) => p.id).join(',')}" data-on="0" data-fk="none:${kind}:${esc(g.title)}">none</button></legend><div class="le-parts">${g.parts
          .map((p) => check(`part:${kind}:${p.id}`, esc(p.name), list.includes(p.id), p.description))
          .join('')}</div></fieldset>`,
      )
      .join('')}</div>`;
  };
  const starters = limits.starters;
  const startBlock = `<div class="le-subsection">${check('lim:starters', 'Limit the starter classes the player begins with', starters !== undefined)}${
    starters
      ? `<div class="le-parts">${STARTER_CHOICES.map((n) => check(`part:starters:${n}`, esc(n), starters.includes(n))).join('')}</div>`
      : '<p class="le-hint">Off: the player begins with every starter class.</p>'
  }</div>`;
  const warnings = limitProblems(doc);
  return `${kindBlock('chassis')}${kindBlock('modules')}${startBlock}${warnings.map((w) => `<p class="le-warn">${esc(w.text)}</p>`).join('')}`;
}

function draw(el: HTMLElement, ctx: RulesCtx): void {
  const doc = ctx.doc();
  const c = doc.climate ?? {};
  const natural = isNaturalSky(doc);
  const weights = skyWeights(doc);
  const [wMin, wMax] = rangeOf(doc, 'wind');
  const [sMin, sMax] = rangeOf(doc, 'solar');
  const day = c.dayStart ?? 0;

  el.innerHTML = `<div class="le-panel le-rules">
    <h3>Level settings</h3>
    <div class="le-subsection"><h4>Weather</h4>
      ${check('natural', 'Natural sky (the seed decides, nothing is limited)', natural)}
      ${
        natural
          ? ''
          : `<div class="le-setting"><span>Skies that may occur <small class="muted">(0 never, higher is likelier)</small></span><div class="le-skies">${SKY_CHOICES.map(
              (s) => `<label>${s.label} <select data-fk="sky:${s.id}">${Array.from({ length: MAX_SKY_WEIGHT + 1 }, (_, n) => `<option${n === weights[s.id] ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`,
            ).join('')}</div></div>
          <label class="le-setting"><span>Spell length (seconds)</span><input type="number" min="${SPELL_RANGE.min}" max="${SPELL_RANGE.max}" value="${c.spellSeconds ?? ''}" placeholder="default" data-fk="spell" /></label>
          ${dual('wind', wMin, wMax, 100, 'Wind', ' %')}
          ${dual('solar', sMin, sMax, 100, 'Sunlight', ' %')}`
      }
      <label class="le-setting"><span>Opening sky</span><select data-fk="startSky"><option value="">Let the seed decide</option>${SKY_CHOICES.map((s) => `<option value="${s.id}"${c.startSky === s.id ? ' selected' : ''}>${s.label}</option>`).join('')}</select></label>
    </div>
    <div class="le-subsection"><h4>Time of day and light</h4>
      <div class="le-setting"><span>Starts at</span><div class="le-dualwrap"><input type="range" min="0" max="119" value="${day}" data-fk="day" aria-label="Time of day at the start" /><output>${timeLabel(day)}</output></div></div>
      ${check('dayFixed', 'Keep it at that time (the day and night cycle stops)', c.dayFixed === true)}
      ${dual('light', c.lightMin ?? 0, c.lightMax ?? 100, 100, 'Daylight', ' %')}
      <p class="le-hint">Daylight is the light units see by: 0 is full dark, 100 full sun. Solar panels follow the sun and the sunlight limits above, not this.</p>
    </div>
    <div class="le-subsection"><h4>Match</h4>
      ${check('fog', 'Fog of war', doc.fog)}
      <div class="le-setting"><span>Seed <small class="muted">(weather order and lightning, not the terrain)</small></span><div class="le-row"><input type="number" min="0" max="2147483647" value="${doc.seed}" data-fk="seed" /><button data-act="reseed" data-fk="reseed">New seed</button></div></div>
      ${check('capOn', "Limit the player's units", doc.unitCap !== undefined)}
      ${doc.unitCap !== undefined ? `<label class="le-setting"><span>Most units</span><input type="number" min="1" max="${MAX_UNITS_PER_PLAYER}" value="${doc.unitCap}" data-fk="cap" /></label>` : ''}
    </div>
    ${conditionHtml(doc, 'victory')}${conditionHtml(doc, 'defeat')}
    <h3>Level classes</h3>
    <p class="le-hint">Designs that belong to this level: an enemy unit, a story building, a unit given to the player. They are listed in the palette for the factions that own them.</p>
    ${classesHtml(doc)}
    <div class="le-row"><button data-act="new" data-fk="new-class">New class…</button></div>
    <h3>Part limits for the player</h3>
    <p class="le-hint">What the player may put in a design of their own in this level. Level classes and other factions are never limited.</p>
    ${limitsHtml(doc)}
  </div>`;
  wire(el, ctx);
}

function wire(el: HTMLElement, ctx: RulesCtx): void {
  const apply = (next: LevelDoc): void => {
    if (next !== ctx.doc()) ctx.commit(next);
    else renderRulesPage(el, ctx);
  };
  const applyCondition = (which: 'victory' | 'defeat', cond: LevelCondition | undefined, why = 'There is nothing of that kind in the level yet.'): void => {
    const d = ctx.doc();
    if (!cond) {
      ctx.notice(why);
      return renderRulesPage(el, ctx);
    }
    const r = setCondition(d, which, cond);
    if (r.error) ctx.notice(r.error);
    apply(r.doc);
  };
  const dualValues = (box: HTMLElement): [number, number] => {
    const [a, b] = [...box.querySelectorAll('input')].map((i) => Number(i.value));
    return [Math.min(a, b), Math.max(a, b)];
  };

  // A two-ended slider shows its ends in order while it is dragged; the change is committed on release.
  el.oninput = (ev) => {
    const t = ev.target as HTMLInputElement;
    const box = t.closest<HTMLElement>('[data-dual]');
    if (box) {
      const [lo, hi] = dualValues(box);
      const out = box.parentElement!.querySelector('output');
      if (out) out.textContent = `${lo} to ${hi}${box.dataset.dual === 'light' || box.dataset.dual === 'wind' || box.dataset.dual === 'solar' ? ' %' : ''}`;
    } else if (t.dataset.fk === 'day') t.parentElement!.querySelector('output')!.textContent = timeLabel(Number(t.value));
  };

  el.onchange = (ev) => {
    const t = ev.target as HTMLInputElement | HTMLSelectElement;
    const fk = t.dataset.fk;
    if (!fk) return;
    const d = ctx.doc();
    const on = t instanceof HTMLInputElement && t.type === 'checkbox' ? t.checked : false;
    const box = t.closest<HTMLElement>('[data-dual]');
    if (box) {
      const [lo, hi] = dualValues(box);
      const which = box.dataset.dual!;
      return apply(which === 'light' ? setLightRange(d, lo, hi) : setRange(d, which as 'wind' | 'solar', lo, hi));
    }
    const [head, a] = fk.split(':');
    switch (head) {
      case 'natural': return apply(setNaturalSky(d, on));
      case 'sky': {
        const w = skyWeights(d);
        w[a] = Number(t.value);
        return apply(setSkyWeights(d, w));
      }
      case 'spell': return apply(setSpellSeconds(d, t.value === '' ? undefined : Number(t.value)));
      case 'startSky': return apply(setStartSky(d, t.value || undefined));
      case 'day': return apply(setTimeOfDay(d, Number(t.value), d.climate?.dayFixed === true));
      case 'dayFixed': return apply(setTimeOfDay(d, d.climate?.dayStart ?? 0, on));
      case 'fog': return apply(setFog(d, on));
      case 'seed': return apply(setSeed(d, Number(t.value)));
      case 'capOn': return apply(setUnitCap(d, on ? 100 : undefined));
      case 'cap': return apply(setUnitCap(d, Number(t.value)));
      case 'victory':
      case 'defeat': {
        const which = head;
        const cur = d[which];
        if (a === 'kind') return applyCondition(which, conditionOfKind(d, t.value as ConditionKind, cur), 'Name a unit or building, or draw a region, first.');
        if (a === 'seconds') return applyCondition(which, { type: 'survive', seconds: Number(t.value) });
        if (a === 'region') return applyCondition(which, { type: 'reach-region', region: t.value });
        if (a === 'name' && cur.type === 'destroy-named') {
          const name = fk.slice(`${which}:name:`.length);
          const names = on ? [...cur.names, name] : cur.names.filter((n) => n !== name);
          return applyCondition(which, { type: 'destroy-named', names }, 'Pick at least one object.');
        }
        return;
      }
      case 'own': {
        const name = fk.slice(4, fk.lastIndexOf(':'));
        const slot = Number(fk.slice(fk.lastIndexOf(':') + 1));
        const cls = d.classes.find((c) => c.name === name);
        if (!cls) return;
        const owners = on ? [...cls.owners, slot] : cls.owners.filter((s) => s !== slot);
        const lost = on ? 0 : classUsage(d, name, slot);
        const go = async (): Promise<void> => {
          if (lost && !(await ctx.confirm(`<p>${esc(d.factions.find((f) => f.slot === slot)?.name ?? 'That faction')} has ${lost} placed ${esc(name)}. Take the class away from it and remove those? (Undo brings them back.)</p>`, 'Remove them'))) return renderRulesPage(el, ctx);
          const r = patchClass(ctx.doc(), name, { owners });
          if (r.error) ctx.notice(r.error);
          apply(r.doc);
        };
        return void go();
      }
      case 'may':
      case 'req': {
        const name = fk.slice(head.length + 1);
        const r = patchClass(d, name, head === 'may' ? { playerMay: on } : { required: on });
        if (r.error) ctx.notice(r.error);
        return apply(r.doc);
      }
      case 'lock': {
        const name = fk.slice(5);
        const r = patchClass(d, name, { lock: t.value as LevelLock });
        if (r.error) ctx.notice(r.error);
        return apply(r.doc);
      }
      case 'lim': return apply(setLimitOn(d, a as LimitKind, on));
      case 'part': return apply(setLimitIds(d, a as LimitKind, [fk.slice(`part:${a}:`.length)], on));
    }
  };

  el.onclick = (ev) => {
    const t = (ev.target as HTMLElement).closest<HTMLButtonElement>('button[data-act]');
    if (!t) return;
    const d = ctx.doc();
    switch (t.dataset.act) {
      case 'reseed': return apply(reseed(d, Math.random()));
      case 'new': return ctx.editClass(null);
      case 'edit': return ctx.editClass(t.dataset.name!);
      case 'remove': {
        const name = t.dataset.name!;
        const used = classUsage(d, name);
        void (async () => {
          if (used && !(await ctx.confirm(`<p>Remove the class <b>${esc(name)}</b> and the ${used} unit${used === 1 ? '' : 's'} or building${used === 1 ? '' : 's'} placed of it? (Undo brings them back.)</p>`, 'Remove'))) return;
          apply(removeClass(ctx.doc(), name).doc);
        })();
        return;
      }
      case 'group': return apply(setLimitIds(d, t.dataset.kind as LimitKind, t.dataset.ids!.split(','), t.dataset.on === '1'));
    }
  };
}
