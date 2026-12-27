import type { LevelCondition, LevelDoc, LevelFaction, LevelObject } from './types';

/*
 * The one writer of level files. Keys come out in a fixed order and the terrain is one row per line, so a
 * git diff of a level shows what changed. Two-space indent, a trailing newline, no other formatting choices.
 */

const faction = (f: LevelFaction) => ({
  slot: f.slot,
  name: f.name,
  colour: f.colour,
  kind: f.kind,
  team: f.team,
  matter: f.matter,
  start: f.start.type === 'none' ? { type: 'none' } : { type: f.start.type, x: f.start.x, y: f.start.y },
  ...(f.bot && { bot: { skill: f.bot.skill, pace: f.bot.pace, ...(f.bot.home && { home: { x: f.bot.home.x, y: f.bot.home.y } }) } }),
});

const object = (o: LevelObject) =>
  o.type === 'field'
    ? { type: 'field', x: o.x, y: o.y, amount: o.amount }
    : {
        type: 'unit',
        owner: o.owner,
        class: o.class,
        x: o.x,
        y: o.y,
        hp: o.hp,
        energy: o.energy,
        ...(o.site && { site: true }),
        ...(o.cargo !== undefined && { cargo: o.cargo }),
        ...(o.name !== undefined && { name: o.name }),
        ...(o.name !== undefined && o.showName && { showName: true }),
      };

const condition = (c: LevelCondition) =>
  c.type === 'survive' ? { type: c.type, seconds: c.seconds } : c.type === 'destroy-named' ? { type: c.type, names: c.names } : c.type === 'reach-region' ? { type: c.type, region: c.region, ...(c.hold ? { hold: c.hold } : {}) } : { type: c.type };

/** The document with its keys in the order they are written. */
function ordered(doc: LevelDoc): unknown {
  return {
    format: doc.format,
    version: doc.version,
    seed: doc.seed,
    meta: {
      name: doc.meta.name,
      ...(doc.meta.description && { description: doc.meta.description }),
      briefing: { title: doc.meta.briefing.title, story: doc.meta.briefing.story, objectives: doc.meta.briefing.objectives, tips: doc.meta.briefing.tips },
    },
    terrain: { width: doc.terrain.width, height: doc.terrain.height, rows: doc.terrain.rows },
    features: doc.features.map((f) => ({ kind: f.kind, x: f.x, y: f.y })),
    factions: doc.factions.map(faction),
    objects: doc.objects.map(object),
    regions: doc.regions.map((r) => ({ name: r.name, x: r.x, y: r.y, w: r.w, h: r.h })),
    markers: doc.markers.map((m) => ({ name: m.name, x: m.x, y: m.y })),
    paths: doc.paths.map((p) => ({ name: p.name, points: p.points.map((q) => ({ x: q.x, y: q.y })) })),
    classes: doc.classes.map((c) => ({ name: c.name, parts: c.parts, program: c.program, owners: c.owners, playerMay: c.playerMay, required: c.required, lock: c.lock })),
    ...(doc.limits && {
      limits: {
        ...(doc.limits.chassis && { chassis: doc.limits.chassis }),
        ...(doc.limits.modules && { modules: doc.limits.modules }),
        ...(doc.limits.starters && { starters: doc.limits.starters }),
        ...(doc.limits.counts && { counts: doc.limits.counts }),
        ...(doc.limits.designs !== undefined && { designs: doc.limits.designs }),
      },
    }),
    ...(doc.unitCap !== undefined && { unitCap: doc.unitCap }),
    ...(doc.climate && {
      climate: {
        ...(doc.climate.skies && { skies: doc.climate.skies }),
        ...(doc.climate.spellSeconds !== undefined && { spellSeconds: doc.climate.spellSeconds }),
        ...(doc.climate.windMin !== undefined && { windMin: doc.climate.windMin }),
        ...(doc.climate.windMax !== undefined && { windMax: doc.climate.windMax }),
        ...(doc.climate.solarMin !== undefined && { solarMin: doc.climate.solarMin }),
        ...(doc.climate.solarMax !== undefined && { solarMax: doc.climate.solarMax }),
        ...(doc.climate.startTime !== undefined && { startTime: doc.climate.startTime }),
        ...(doc.climate.dayCycle === false && { dayCycle: false }),
        ...(doc.climate.startSky !== undefined && { startSky: doc.climate.startSky }),
        ...(doc.climate.lightMin !== undefined && { lightMin: doc.climate.lightMin }),
        ...(doc.climate.lightMax !== undefined && { lightMax: doc.climate.lightMax }),
      },
    }),
    fog: doc.fog,
    victory: condition(doc.victory),
    defeat: condition(doc.defeat),
    triggers: doc.triggers,
    strings: Object.fromEntries(Object.entries(doc.strings).map(([k, s]) => [k, { speaker: s.speaker, text: s.text, ...(s.help && { help: s.help }), ...(s.voice && { voice: { tag: s.voice.tag, ms: s.voice.ms } }), ...(s.portrait && { portrait: s.portrait }) }])),
    ...(doc.speakers && Object.keys(doc.speakers).length > 0 && { speakers: doc.speakers }),
  };
}

/** The document as file text: stable key order, two-space indent, one terrain row per line, trailing newline. */
export function serialiseLevel(doc: LevelDoc): string {
  return `${JSON.stringify(ordered(doc), null, 2)}\n`;
}
