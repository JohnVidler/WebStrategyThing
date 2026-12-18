import { LEVEL_CAPS, MAX_UNITS_PER_PLAYER, type LevelDoc } from '@wst/engine';
import { esc } from './pageKit';
import { PREVIEW_LIGHTS, type SkyPreview } from './weatherPreview';
import {
  CONDITION_TYPES,
  DAY_SECONDS,
  MAX_SKY_WEIGHT,
  SKIES,
  TIMES,
  dayRuns,
  isNaturalSky,
  namedObjects,
  rangeOf,
  setCondition,
  setConditionName,
  setConditionRegion,
  setConditionHold,
  setConditionSeconds,
  setDayCycle,
  setFog,
  setNaturalSky,
  setRange,
  setSeed,
  setSkyWeight,
  setSpellSeconds,
  setStartSky,
  setStartTime,
  setUnitCap,
  settingsWarnings,
  skyWeights,
  startTimeOf,
  timeWord,
  type ConditionKey,
  type RangeKey,
} from './levelSettings';

/**
 * The Level settings group of the Level rules tab (EDITOR_PLAN.md, M3e): the DOM over the pure edits in `levelSettings.ts`.
 * `settingsHtml` writes the group, `wireSettings` connects it. Sliders show their value while they move and change the level only
 * when let go, so a drag is one undo step and the tab is not redrawn under the pointer.
 */

export interface SettingsHost {
  doc(): LevelDoc;
  commit(doc: LevelDoc): void;
  say(text: string): void;
  /** The map's weather preview (client side only, never saved); absent where there is no map to show it on. */
  skyPreview?: { get(): SkyPreview; set(p: SkyPreview): void };
}

const RANGES: readonly { key: RangeKey; title: string; hint: string }[] = [
  { key: 'wind', title: 'Wind', hint: 'How strong the wind blows: wind turbines follow it.' },
  { key: 'solar', title: 'Sunlight for solar panels', hint: 'What solar panels receive at most and at least, whatever the clouds do. The light on the map is the Daylight range below.' },
  { key: 'light', title: 'Daylight range', hint: 'The light itself, as the player sees it and as units see by it: raise the minimum so it never gets fully dark, lower the maximum to hold a level in dusk.' },
];

const rangeText = (lo: number, hi: number): string => (lo === 0 && hi === 100 ? 'no limit' : `${lo} to ${hi}`);

function dual(key: RangeKey, lo: number, hi: number, disabled = false): string {
  const input = (end: 'lo' | 'hi', v: number): string => `<input type="range" min="0" max="100" step="1" value="${v}" data-end="${end}" aria-label="${key} ${end === 'lo' ? 'minimum' : 'maximum'}"${disabled ? ' disabled' : ''} />`;
  return `<span class="le-dual" data-range="${key}" style="--lo:${lo}%;--hi:${hi}%">${input('lo', lo)}${input('hi', hi)}</span><output data-out="${key}">${rangeText(lo, hi)}</output>`;
}

function conditionBlock(doc: LevelDoc, key: ConditionKey): string {
  const c = doc[key];
  const info = CONDITION_TYPES.find((t) => t.id === c.type)!;
  const names = namedObjects(doc);
  let param = '';
  if (c.type === 'survive') param = `<label class="le-inline">Seconds <input type="number" min="1" max="86400" step="1" value="${c.seconds}" data-cond-seconds="${key}" /></label>`;
  if (c.type === 'destroy-named') {
    const all = [...new Set([...names, ...c.names])];
    param = `<div class="le-checks">${all.map((n) => `<label class="le-inline"><input type="checkbox" data-cond-name="${key}:${esc(n)}"${c.names.includes(n) ? ' checked' : ''} /> ${esc(n)}${names.includes(n) ? '' : ' (gone)'}</label>`).join('')}</div>`;
  }
  if (c.type === 'reach-region') {
    const all = [...new Set([...doc.regions.map((r) => r.name), c.region])];
    param = `<label class="le-inline">Region <select data-cond-region="${key}">${all.map((n) => `<option value="${esc(n)}"${n === c.region ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label> <label class="le-inline" title="0: getting in is enough. Otherwise a unit must stay in the region this long without a break">Hold for <input type="number" min="0" max="3600" step="1" value="${c.hold ?? 0}" data-cond-hold="${key}" /> seconds</label>`;
  }
  return `<div class="le-limit"><div class="le-row"><b>${key === 'victory' ? 'Victory' : 'Defeat'}</b>
    <select data-cond="${key}" aria-label="${key} rule">${CONDITION_TYPES.map((t) => `<option value="${t.id}"${t.id === c.type ? ' selected' : ''}>${t.label}</option>`).join('')}</select>${param}</div>
    <p class="muted">${esc(info[key])}</p></div>`;
}

export function settingsHtml(doc: LevelDoc, preview?: SkyPreview): string {
  const natural = isNaturalSky(doc);
  const weights = skyWeights(doc);
  const startTime = startTimeOf(doc);
  const start = doc.climate?.startSky;
  const warnings = settingsWarnings(doc);
  const skyRows = SKIES.map(
    (s) => `<label class="le-weight" title="${esc(s.title)}">${esc(s.label)} <input type="range" min="0" max="${MAX_SKY_WEIGHT}" step="1" value="${weights[s.id]}" data-sky="${s.id}"${natural ? ' disabled' : ''} /><output data-out="sky-${s.id}">${weights[s.id] || 'never'}</output></label>`,
  ).join('');
  return `<h3>Level settings</h3>
    <h4>Weather</h4>
    <div class="le-limit"><label class="le-inline" title="Leave the weather to the game: any sky may come, in the game's usual mix"><input type="checkbox" id="le-natural"${natural ? ' checked' : ''} /> Natural sky</label>
      ${natural ? '<span class="muted"> Any weather may come, as in an ordinary match. Untick to choose which.</span>' : `<p class="muted">How likely each sky is when a spell of weather ends. A sky at "never" does not occur; a higher number is likelier.</p><div class="le-weights">${skyRows}</div>
      <div class="le-row"><label class="le-inline">A spell lasts <input type="number" id="le-spell" min="10" max="1800" step="5" value="${doc.climate?.spellSeconds ?? 180}" /> seconds</label>
      <label class="le-inline">Opens with <select id="le-startsky"><option value="">The seed decides</option>${SKIES.map((s) => `<option value="${s.id}"${start === s.id ? ' selected' : ''}>${esc(s.label)}</option>`).join('')}</select></label></div>`}</div>
    ${RANGES.filter((r) => r.key !== 'light')
      .map((r) => {
        const [lo, hi] = rangeOf(doc, r.key);
        return `<div class="le-row le-range" title="${esc(r.hint)}"><span class="le-rlabel">${r.title}</span>${dual(r.key, lo, hi, natural)}</div>`;
      })
      .join('')}
    ${preview ? `<div class="le-row" title="Shows a sky and a time of day on the Map tab so you can see how the level will look. Only the editor's map changes: nothing is saved in the level."><span class="le-rlabel">Preview on the map</span>
      <select id="le-pv-sky" aria-label="Preview sky"><option value="">No sky</option>${SKIES.map((k) => `<option value="${k.id}"${preview.sky === k.id ? ' selected' : ''}>${esc(k.label)}</option>`).join('')}</select>
      <select id="le-pv-light" aria-label="Preview light">${PREVIEW_LIGHTS.map((l) => `<option value="${l.id}"${preview.light === l.id ? ' selected' : ''}>${esc(l.label)}</option>`).join('')}</select>
      <span class="muted">Shown on the Map tab. With Reduce motion on, only the light is shown.</span></div>` : ''}
    <h4>Time of day and light</h4>
    <div class="le-row" title="Where in the day and night the level starts: the sun rises at 0, is highest at 42, sets at 84 and it is night until ${DAY_SECONDS}"><span class="le-rlabel">Starts at</span>
      <input type="range" id="le-time" min="0" max="${DAY_SECONDS - 1}" step="1" value="${startTime}" /><output id="le-time-out">${esc(timeWord(startTime))} (${startTime} s)</output>
      <select id="le-time-pick" aria-label="Time of day">${TIMES.map((t) => `<option value="${t.at}"${t.at === startTime ? ' selected' : ''}>${t.label}</option>`).join('')}<option value=""${TIMES.some((t) => t.at === startTime) ? ' hidden' : ' selected'}>Custom</option></select></div>
    <div class="le-row"><label class="le-inline" title="Off: the day and night stand still at the time above, for a level held in dusk or in the dark"><input type="checkbox" id="le-cycle"${dayRuns(doc) ? ' checked' : ''} /> The day and night cycle runs</label></div>
    ${(() => {
      const r = RANGES.find((x) => x.key === 'light')!;
      const [lo, hi] = rangeOf(doc, 'light');
      return `<div class="le-row le-range" title="${esc(r.hint)}"><span class="le-rlabel">${r.title}</span>${dual('light', lo, hi)}</div>`;
    })()}
    <h4>Other</h4>
    <div class="le-row"><label class="le-inline" title="Off: the player sees the whole map, and may build anywhere"><input type="checkbox" id="le-fog"${doc.fog ? ' checked' : ''} /> Fog of war</label>
      <label class="le-inline" title="At most this many units for the player at once (buildings and drones do not count)"><input type="checkbox" id="le-capon"${doc.unitCap !== undefined ? ' checked' : ''} /> Limit the player's units to <input type="number" id="le-cap" min="1" max="${MAX_UNITS_PER_PLAYER}" step="1" value="${doc.unitCap ?? MAX_UNITS_PER_PLAYER}"${doc.unitCap === undefined ? ' disabled' : ''} /></label></div>
    <div class="le-row" title="Decides the order of the weather and where lightning falls. It does not change the terrain."><label class="le-inline">Seed <input type="number" id="le-wseed" min="0" max="${LEVEL_CAPS.maxSeed}" step="1" value="${doc.seed}" /></label><button id="le-wseed-new" title="Pick a new seed">New seed</button></div>
    <h4>Victory and defeat</h4>
    ${conditionBlock(doc, 'victory')}
    ${conditionBlock(doc, 'defeat')}
    ${warnings.length ? `<div class="le-warnings">${warnings.map((w) => `<p class="bad">${esc(w)}</p>`).join('')}</div>` : ''}`;
}

export function wireSettings(root: HTMLElement, h: SettingsHost, redraw: () => void): void {
  const commit = (next: LevelDoc): void => {
    if (next === h.doc()) return;
    h.commit(next);
    redraw();
  };
  const get = <T extends HTMLElement>(sel: string): T | null => root.querySelector<T>(sel);
  const all = <T extends HTMLElement>(sel: string): T[] => [...root.querySelectorAll<T>(sel)];
  const num = (el: HTMLInputElement, fallback: number): number => (el.value.trim() === '' || !Number.isFinite(Number(el.value)) ? fallback : Number(el.value));

  const pvSky = get<HTMLSelectElement>('#le-pv-sky');
  const pvLight = get<HTMLSelectElement>('#le-pv-light');
  if (pvSky && pvLight && h.skyPreview) {
    const sp = h.skyPreview;
    const set = (): void => sp.set({ sky: pvSky.value, light: pvLight.value as SkyPreview['light'] });
    pvSky.onchange = set;
    pvLight.onchange = set;
  }
  get<HTMLInputElement>('#le-natural')!.onchange = (ev) => commit(setNaturalSky(h.doc(), (ev.target as HTMLInputElement).checked));
  for (const b of all<HTMLInputElement>('[data-sky]')) {
    b.oninput = () => {
      const out = get(`[data-out="sky-${b.dataset.sky}"]`);
      if (out) out.textContent = Number(b.value) === 0 ? 'never' : b.value;
    };
    b.onchange = () => commit(setSkyWeight(h.doc(), b.dataset.sky!, Number(b.value)));
  }
  const spell = get<HTMLInputElement>('#le-spell');
  if (spell) spell.onchange = () => commit(setSpellSeconds(h.doc(), num(spell, 180) === 180 ? undefined : num(spell, 180)));
  const startSky = get<HTMLSelectElement>('#le-startsky');
  if (startSky) startSky.onchange = () => commit(setStartSky(h.doc(), startSky.value || undefined));

  for (const wrap of all<HTMLElement>('.le-dual')) {
    const key = wrap.dataset.range as RangeKey;
    const lo = wrap.querySelector<HTMLInputElement>('[data-end="lo"]')!;
    const hi = wrap.querySelector<HTMLInputElement>('[data-end="hi"]')!;
    const out = get(`[data-out="${key}"]`)!;
    const show = (): void => {
      wrap.style.setProperty('--lo', `${lo.value}%`);
      wrap.style.setProperty('--hi', `${hi.value}%`);
      out.textContent = rangeText(Number(lo.value), Number(hi.value));
      // When the ends meet in the upper half only the minimum can still move (down), so it must be the one on top.
      lo.style.zIndex = Number(lo.value) >= Number(hi.value) && Number(lo.value) > 50 ? '2' : '1';
    };
    show();
    // The ends cannot cross: the one being moved pushes up against the other.
    lo.oninput = () => {
      if (Number(lo.value) > Number(hi.value)) lo.value = hi.value;
      show();
    };
    hi.oninput = () => {
      if (Number(hi.value) < Number(lo.value)) hi.value = lo.value;
      show();
    };
    lo.onchange = hi.onchange = () => commit(setRange(h.doc(), key, Number(lo.value), Number(hi.value)));
  }

  const time = get<HTMLInputElement>('#le-time')!;
  time.oninput = () => (get('#le-time-out')!.textContent = `${timeWord(Number(time.value))} (${time.value} s)`);
  time.onchange = () => commit(setStartTime(h.doc(), Number(time.value)));
  get<HTMLSelectElement>('#le-time-pick')!.onchange = (ev) => {
    const v = (ev.target as HTMLSelectElement).value;
    if (v !== '') commit(setStartTime(h.doc(), Number(v)));
  };
  get<HTMLInputElement>('#le-cycle')!.onchange = (ev) => commit(setDayCycle(h.doc(), (ev.target as HTMLInputElement).checked));

  get<HTMLInputElement>('#le-fog')!.onchange = (ev) => commit(setFog(h.doc(), (ev.target as HTMLInputElement).checked));
  const capOn = get<HTMLInputElement>('#le-capon')!;
  const cap = get<HTMLInputElement>('#le-cap')!;
  capOn.onchange = () => commit(setUnitCap(h.doc(), capOn.checked ? Math.min(MAX_UNITS_PER_PLAYER, 50) : undefined));
  cap.onchange = () => commit(setUnitCap(h.doc(), num(cap, MAX_UNITS_PER_PLAYER)));
  const seed = get<HTMLInputElement>('#le-wseed')!;
  seed.onchange = () => commit(setSeed(h.doc(), num(seed, h.doc().seed)));
  get<HTMLButtonElement>('#le-wseed-new')!.onclick = () => commit(setSeed(h.doc(), Math.floor(Math.random() * (LEVEL_CAPS.maxSeed + 1))));

  for (const sel of all<HTMLSelectElement>('[data-cond]')) {
    sel.onchange = () => {
      const r = setCondition(h.doc(), sel.dataset.cond as ConditionKey, sel.value as never);
      if (r.error) {
        h.say(r.error);
        redraw();
      } else commit(r.doc);
    };
  }
  for (const b of all<HTMLInputElement>('[data-cond-hold]')) b.onchange = () => commit(setConditionHold(h.doc(), b.dataset.condHold as ConditionKey, num(b, 0)));
  for (const b of all<HTMLInputElement>('[data-cond-seconds]')) b.onchange = () => commit(setConditionSeconds(h.doc(), b.dataset.condSeconds as ConditionKey, num(b, 600)));
  for (const b of all<HTMLInputElement>('[data-cond-name]')) {
    b.onchange = () => {
      const [key, name] = b.dataset.condName!.split(/:(.+)/) as [ConditionKey, string];
      const next = setConditionName(h.doc(), key, name, b.checked);
      if (next === h.doc()) {
        h.say('At least one object must stay ticked.');
        redraw();
      } else commit(next);
    };
  }
  for (const b of all<HTMLSelectElement>('[data-cond-region]')) b.onchange = () => commit(setConditionRegion(h.doc(), b.dataset.condRegion as ConditionKey, b.value));
}
