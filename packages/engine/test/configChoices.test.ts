import { describe, expect, it } from 'vitest';
import { BLOCKS, CONFIG_CHOICES, CONFIG_NAMES, configChoices, configFromText, configToText, EVENTS, FLOW_HOST } from '../src';

const fields = [
  ...EVENTS.flatMap((e) => e.config.map((f) => ({ owner: e.name, f }))),
  ...BLOCKS.flatMap((b) => b.settings.map((f) => ({ owner: b.name, f }))),
];

describe('setting drop-downs', () => {
  it('every choice is accepted by the text editor and shown back as itself', () => {
    for (const [key, choices] of Object.entries(CONFIG_CHOICES)) {
      const [owner, name] = key.split('.');
      const hit = fields.find((x) => x.owner === owner && x.f.name === name);
      expect(hit, key).toBeDefined();
      for (const c of choices) {
        const v = configFromText(owner, hit!.f, c.text, FLOW_HOST);
        expect(configToText(owner, hit!.f, v, FLOW_HOST), `${key} ${c.text}`).toBe(hit!.f.type === 'ints' ? c.text : c.text);
      }
    }
  });

  it('every setting that has named constants is a drop-down, and every default is one of the choices', () => {
    for (const key of Object.keys(CONFIG_NAMES)) expect(CONFIG_CHOICES[key], key).toBeDefined();
    for (const { owner, f } of fields) {
      const choices = configChoices(owner, f);
      if (!choices) continue;
      const shown = configToText(owner, f, undefined, FLOW_HOST);
      for (const part of f.type === 'ints' ? shown.split(', ').filter(Boolean) : [shown]) {
        expect(choices.map((c) => c.text), `${owner}.${f.name} default`).toContain(part);
      }
    }
  });
});
