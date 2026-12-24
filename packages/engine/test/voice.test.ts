import { describe, expect, it } from 'vitest';
import { FLOW_HOST, parseText, printText, Simulation, TaskFlag, TaskType, TILE, VOICE_CHANCE_PERCENT, VOICE_LINE_TAGS, VoiceBox, VoiceChance, VoiceLine, VoiceScope, type VoiceCue } from '../src';
import { prog } from './helpers';

const parts = ['chassis.light', 'cpu.basic', 'motor.small', 'battery.cell'];
const ORDERS = 'use(TakeOrders, { types: [MOVE, STOP, CHARGE], urgent: REPLACE });\nuse(VoiceLines);\n';

/** Steps `n` ticks, handing back every cue raised (commit() empties them each tick, as the server does). */
function run(sim: Simulation, n: number): VoiceCue[] {
  const out: VoiceCue[] = [];
  for (let i = 0; i < n; i++) {
    sim.step();
    out.push(...sim.voices.cues);
    sim.commit();
  }
  return out;
}

/** Gives every unit of `ids` an order as one command to one selection. */
const command = (sim: Simulation, ids: number[], give: (e: number) => void): void => sim.orderGroup(() => ids.forEach(give));

function squad(source: string, count: number, seed = 1) {
  const sim = new Simulation({ width: 40, height: 40, seed });
  const bp = sim.blueprints.define(1, 'Trooper', parts);
  sim.setProgram(bp.id, prog(source));
  const ids: number[] = [];
  for (let i = 0; i < count; i++) ids.push(sim.spawnUnit(bp, (5 + i) * TILE, 5 * TILE));
  run(sim, 2);
  return { sim, ids };
}

describe('voice lines: orders', () => {
  it('one unit of the group answers a player order, never all of them', () => {
    const { sim, ids } = squad(ORDERS, 6);
    command(sim, ids, (e) => sim.issueOrder(1, e, 30, 30, -1, false));
    const cues = run(sim, 4);
    expect(cues.map((c) => c.line)).toEqual([VoiceLine.OrderMove]);
    expect(ids).toContain(cues[0].unit);
    expect(cues[0].owner).toBe(1);
  });

  it('picks the speaker at random each time an order is given', () => {
    const speakers = new Set<number>();
    for (let seed = 1; seed <= 16; seed++) {
      const { sim, ids } = squad(ORDERS, 6, seed);
      command(sim, ids, (e) => sim.issueOrder(1, e, 30, 30, -1, false));
      const cues = run(sim, 4);
      expect(cues.length).toBe(1);
      speakers.add(ids.indexOf(cues[0].unit));
    }
    expect(speakers.size).toBeGreaterThan(2);
  });

  it('is the same every run (deterministic from the seed)', () => {
    const pick = () => {
      const { sim, ids } = squad(ORDERS, 6, 7);
      command(sim, ids, (e) => sim.issueOrder(1, e, 30, 30, -1, false));
      return run(sim, 4).map((c) => ids.indexOf(c.unit));
    };
    expect(pick()).toEqual(pick());
  });

  it('a second command is a second group, with its own speaker', () => {
    const { sim, ids } = squad(ORDERS, 4);
    command(sim, ids, (e) => sim.issueOrder(1, e, 30, 30, -1, false));
    const first = run(sim, 4);
    command(sim, ids, (e) => sim.issueStop(1, e, false));
    expect([...first, ...run(sim, 4)].map((c) => c.line).sort()).toEqual([VoiceLine.OrderMove, VoiceLine.OrderStop].sort());
  });

  it('stays silent for an order that did not come from the player', () => {
    const { sim, ids } = squad(ORDERS, 3);
    for (const e of ids) sim.pushOrder(e, TaskType.Move, 30, 30, -1, TaskFlag.Building);
    expect(run(sim, 4)).toEqual([]);
  });

  it('does not tie an order given outside a command group to anyone', () => {
    const { sim, ids } = squad(ORDERS, 3);
    run(sim, 30); // a group opened earlier has expired by now
    for (const e of ids) sim.issueOrder(1, e, 30, 30, -1, false);
    expect(run(sim, 4)).toEqual([]);
  });
});

describe('voice lines: finishing and hurt', () => {
  const DONE = `on(Order, { types: [MOVE] }, (type, tx, ty) => {
  goTo(tx, ty, {
    arrived: () => {
      voice(VOICE_DONE_MOVE, VOICE_ALWAYS);
      nextOrder();
    },
  });
});`;

  it('says it is done when a player order ends, once for a whole run of queued orders', () => {
    const { sim, ids } = squad(DONE, 1);
    sim.orderGroup(() => {
      sim.issueOrder(1, ids[0], 8, 5, -1, true);
      sim.issueOrder(1, ids[0], 8, 8, -1, true);
    });
    const cues = run(sim, 200);
    expect(cues.map((c) => c.line)).toEqual([VoiceLine.DoneMove]);
    expect(sim.tasks[ids[0]]!.count).toBe(0);
  });

  it('is silent when the unit chose the job itself', () => {
    const { sim, ids } = squad(DONE, 1);
    sim.pushOrder(ids[0], TaskType.Move, 8, 5, -1, TaskFlag.Building);
    expect(run(sim, 200)).toEqual([]);
  });

  it('cries out when hit, then stays quiet for a while', () => {
    const { sim, ids } = squad("on(Damaged, () => {\n  voice(VOICE_HIT, VOICE_ALWAYS);\n});", 1);
    sim.damage(ids[0], 1, 2);
    sim.damage(ids[0], 1, 2);
    expect(run(sim, 3).map((c) => c.line)).toEqual([VoiceLine.Hit]);
    sim.damage(ids[0], 1, 2);
    expect(run(sim, 3)).toEqual([]);
    run(sim, 100);
    sim.damage(ids[0], 1, 2);
    expect(run(sim, 3).map((c) => c.line)).toEqual([VoiceLine.Hit]);
  });

  it('gets its last word in as it dies', () => {
    const { sim, ids } = squad("on(Died, () => {\n  voice(VOICE_DEATH, VOICE_ALWAYS);\n});", 1);
    sim.damage(ids[0], 10_000, 2);
    const cues = run(sim, 2);
    expect(cues.map((c) => [c.line, c.unit, c.owner])).toEqual([[VoiceLine.Death, ids[0], 1]]);
    expect(sim.world.isAlive(ids[0])).toBe(false);
  });

  it('the default programs voice their units without any extra work', () => {
    // Fighter-style default: TakeOrders and VoiceLines are in every unit class, so a plain hit raises no error and a kill is voiced at the usual chance.
    const { sim, ids } = squad(ORDERS, 20);
    for (const e of ids) sim.damage(e, 10_000, 2);
    const deaths = run(sim, 2).filter((c) => c.line === VoiceLine.Death).length;
    expect(deaths).toBeGreaterThan(0);
    expect(deaths).toBeLessThanOrEqual(20);
  });
});

describe('VoiceBox', () => {
  const box = new VoiceBox(1, () => true);
  let clock = 0;
  const ask = (line: number, chance: number, tick: number, e: number): number => {
    box.who.tick = tick;
    box.who.owner = 1;
    box.who.e = e;
    box.who.orders = 1;
    box.who.frontFlags = TaskFlag.Player;
    return box.say(line, chance, VoiceScope.Self);
  };

  it('plays at about the chance of each mode', () => {
    for (const mode of [VoiceChance.Always, VoiceChance.Frequently, VoiceChance.Often, VoiceChance.Sometimes, VoiceChance.Occasionally, VoiceChance.Rarely, VoiceChance.Never]) {
      let played = 0;
      const n = 4000;
      for (let i = 0; i < n; i++) {
        played += ask(VoiceLine.DoneBuild, mode, 1000 * ++clock, i);
        box.clear();
      }
      expect(played / n).toBeGreaterThan(VOICE_CHANCE_PERCENT[mode] / 100 - 0.03);
      expect(played / n).toBeLessThan(VOICE_CHANCE_PERCENT[mode] / 100 + 0.03);
    }
  });

  it('ignores a line that does not exist', () => {
    expect(ask(0, VoiceChance.Always, 1, 1)).toBe(0);
    expect(ask(99, VoiceChance.Always, 1, 1)).toBe(0);
  });

  it('every line has a sound tag the manifest can list', () => {
    for (const line of Object.values(VoiceLine)) expect(VOICE_LINE_TAGS[line]).toMatch(/^voice(\.[a-z_]+)+$/);
    expect(new Set(VOICE_LINE_TAGS).size).toBe(VOICE_LINE_TAGS.length);
  });
});

describe('voice() in scripts', () => {
  it('reads and prints as self.voice with the constants', () => {
    const src = 'on(Damaged, () => {\n  self.voice(VOICE_HIT, VOICE_RARELY, VOICE_SELF);\n});\n';
    const parsed = parseText(src, FLOW_HOST);
    expect(parsed.errors.map((e) => e.message)).toEqual([]);
    expect(printText(parsed.doc, FLOW_HOST)).toBe(src);
  });

  it('may leave out the chance and the scope', () => {
    expect(parseText('on(Damaged, () => {\n  voice(VOICE_HIT);\n});', FLOW_HOST).errors).toEqual([]);
  });
});
