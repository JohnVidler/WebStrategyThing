import { describe, expect, it } from 'vitest';
import { defineClass, Simulation, TILE, VOICE_CONSTANT_DOCS, VOICE_LINE_TAGS, VOICE_SPEAKER_NAMES, VoiceLine, VoiceSpeaker, voiceSpeaker, voiceTag, WASP_CLASS, type VoiceCue } from '../src';
import { prog } from './helpers';

const parts = ['chassis.light', 'cpu.basic', 'motor.small', 'battery.cell'];

function run(sim: Simulation, n: number): VoiceCue[] {
  const out: VoiceCue[] = [];
  for (let i = 0; i < n; i++) {
    sim.step();
    out.push(...sim.voices.cues);
    sim.commit();
  }
  return out;
}

/** One unit with `source` as its program, given a move order, and the cues it raises. */
function orderedCues(source: string): VoiceCue[] {
  const sim = new Simulation({ width: 40, height: 40, seed: 3 });
  const bp = sim.blueprints.define(1, 'Trooper', parts);
  sim.setProgram(bp.id, prog(source));
  const e = sim.spawnUnit(bp, 5 * TILE, 5 * TILE);
  run(sim, 3);
  sim.orderGroup(() => sim.issueOrder(1, e, 30, 30, -1, false));
  return run(sim, 4);
}

const ORDERS = 'use(TakeOrders, { types: [MOVE, STOP, CHARGE], urgent: REPLACE });\nuse(VoiceLines);\n';

describe('voice speakers', () => {
  it('names the sound tag after the speaker and the line', () => {
    expect(voiceTag(VoiceSpeaker.Marine, VoiceLine.OrderMove)).toBe('voice.marine.order.move');
    expect(voiceTag(VoiceSpeaker.Drone, VoiceLine.Hit)).toBe('voice.drone.hit');
    expect(voiceTag(VoiceSpeaker.Scout, VoiceLine.DoneBuild)).toBe('voice.scout.done.build');
    expect(voiceTag(VoiceSpeaker.Machine, VoiceLine.EnemySpotted)).toBe('voice.machine.enemy_spotted');
    expect(voiceTag(VoiceSpeaker.Operator, 0)).toBe('');
    expect(voiceTag(VoiceSpeaker.Marine, 999)).toBe('');
  });

  it('an unknown or crafted speaker is the default speaker, never a speaker that is not there', () => {
    for (const bad of [0, -1, 7, 99, 1.5, NaN, Infinity]) expect(voiceSpeaker(bad)).toBe(VoiceSpeaker.Marine);
    for (const bad of [-1, 99, 1e9]) expect(voiceTag(bad, VoiceLine.Hit)).toBe('voice.marine.hit');
    for (let s = 1; s < VOICE_SPEAKER_NAMES.length; s++) expect(voiceSpeaker(s)).toBe(s);
  });

  it('has a script constant for every speaker and every line', () => {
    const names = new Map(VOICE_CONSTANT_DOCS.map(([n, v]) => [n, v]));
    for (const [i, name] of VOICE_SPEAKER_NAMES.slice(1).entries()) expect(names.get(`VOICE_${name.toUpperCase()}`)).toBe(i + 1);
    expect(VOICE_LINE_TAGS.length).toBe(VoiceLine.Kill + 1);
    for (const [name, value] of Object.entries(VoiceLine)) expect(names.get(`VOICE_${name.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase()}`)).toBe(value);
  });

  it('a unit that never picks a voice speaks as the marine', () => {
    const cues = orderedCues(ORDERS);
    expect(cues.map((c) => c.line)).toEqual([VoiceLine.OrderMove]);
    expect(voiceTag(cues[0].speaker, cues[0].line)).toBe('voice.marine.order.move');
  });

  it("the VoiceCharacter block sets the unit's speaker, and its cues carry it", () => {
    for (const [constant, speaker] of [['VOICE_VETERAN', VoiceSpeaker.Veteran], ['VOICE_SCOUT', VoiceSpeaker.Scout], ['VOICE_MACHINE', VoiceSpeaker.Machine]] as const) {
      const cues = orderedCues(`use(VoiceCharacter, { speaker: ${constant} });\n${ORDERS}`);
      expect(cues.map((c) => c.speaker)).toEqual([speaker]);
    }
  });

  it('setVoice() with a value that is not a speaker falls back to the default', () => {
    const cues = orderedCues(`on(Spawned, () => {\n  setVoice(99);\n});\n${ORDERS}`);
    expect(cues.map((c) => c.speaker)).toEqual([VoiceSpeaker.Marine]);
  });

  it('a Wasp has no program but is still a drone: it cries out in its own voice when it is hurt and when it dies', () => {
    const sim = new Simulation({ width: 60, height: 40, seed: 9 });
    const wasp = defineClass(sim, 1, WASP_CLASS);
    const ids: number[] = [];
    for (let i = 0; i < 60; i++) ids.push(sim.spawnUnit(wasp, (5 + (i % 30)) * TILE, (5 + Math.floor(i / 30)) * TILE));
    run(sim, 2);
    const cues: VoiceCue[] = [];
    for (const e of ids) {
      sim.damage(e, 1, 2);
      cues.push(...run(sim, 14)); // longer than a player's combat cooldown, so each can speak
    }
    for (const e of ids) {
      sim.damage(e, 1e6, 2);
      cues.push(...run(sim, 6));
    }
    expect(cues.length).toBeGreaterThan(0);
    expect(cues.every((c) => c.speaker === VoiceSpeaker.Drone && [VoiceLine.Hit, VoiceLine.BadlyHurt, VoiceLine.Death].includes(c.line as never))).toBe(true);
    expect(cues.some((c) => c.line === VoiceLine.Death)).toBe(true);
  });
});
