import { describe, expect, it } from 'vitest';
import { CASTER_FLOATS, INSTANCE_FLOATS, SUN, casterMoved, emptyBounds, fitShadow, growBounds, inView, packInstances, shadowPixelsFor, placeChild, project, shadowArea, type Instance } from '../src/gfx/math';
import { GfxScene, mesh } from '../src/gfx/scene';
import { addCrystalLayer } from '../src/gfx/terrain';

const at = (model: number, x: number): Instance => ({ model, x, y: 0, z: 0, heading: 0, team: 0xff8000 });

describe('gfx projection', () => {
  it('keeps the ground square and moves height up the screen', () => {
    const c = { x: 2, y: 3, ppt: 10, tilt: 0.5 };
    expect(project(c, 100, 60, 3, 4, 0)).toEqual([60, 40]);
    expect(project(c, 100, 60, 3, 4, 2)).toEqual([60, 30]);
  });
});

describe('gfx pieces', () => {
  it('turn their pivot with the parent', () => {
    const parent: Instance = { model: 0, x: 1, y: 2, z: 0.5, heading: Math.PI / 2, scale: 2, team: 7 };
    const child = placeChild(parent, [50, 0, 20], at(1, 0), 0.25);
    expect(child.x).toBeCloseTo(1);
    expect(child.y).toBeCloseTo(3);
    expect(child.z).toBeCloseTo(0.9);
    expect(child.heading).toBeCloseTo(Math.PI / 2 + 0.25);
    expect(child.team).toBe(7);
  });
});

describe('gfx instance packing', () => {
  it('groups by model, with each model’s own numbers, and says when a caster moved', () => {
    const data = new Float32Array(3 * INSTANCE_FLOATS), counts = new Int32Array(2), starts = new Int32Array(2);
    const list = [at(1, 5), at(0, 6), at(1, 7)];
    packInstances(list, 3, data, counts, starts, [{ pattern: 0.5, top: 80 }, undefined]);
    expect([...counts]).toEqual([1, 2]);
    expect([...starts]).toEqual([0, 1]);
    expect([data[0], data[INSTANCE_FLOATS], data[2 * INSTANCE_FLOATS]]).toEqual([6, 5, 7]);
    expect([data[6], data[9], data[10], data[INSTANCE_FLOATS + 9]]).toEqual([0xff8000, 0.5, 80, 1]);
    const kept = new Float32Array(CASTER_FLOATS);
    expect(casterMoved(list[0], 0, kept)).toBe(true);
    expect(casterMoved(list[0], 0, kept)).toBe(false);
    list[0].team = 1;
    expect(casterMoved(list[0], 0, kept)).toBe(false);
    list[0].heading = 1;
    expect(casterMoved(list[0], 0, kept)).toBe(true);
  });

  it('keeps the shadow map small', () => {
    expect([shadowPixelsFor(10), shadowPixelsFor(1100), shadowPixelsFor(2100), shadowPixelsFor(9000)]).toEqual([1024, 1280, 2048, 2048]);
  });
});

describe('gfx damage', () => {
  it('is packed with its seed (the model id by default) and carried to pieces', () => {
    const data = new Float32Array(2 * INSTANCE_FLOATS), counts = new Int32Array(4), starts = new Int32Array(4);
    packInstances([{ ...at(2, 0), damage: 0.5, seed: 9 }, at(3, 0)], 2, data, counts, starts);
    expect([data[11], data[12], data[INSTANCE_FLOATS + 11], data[INSTANCE_FLOATS + 12]]).toEqual([0.5, 9, 0, 3]);
    const child = placeChild({ ...at(0, 0), damage: 0.75, seed: 4 }, [0, 0, 0], at(1, 0));
    expect([child.damage, child.seed]).toEqual([0.75, 4]);
  });
});

describe('gfx shadow fit', () => {
  it('holds the whole visible area, and puts what is nearer the sun nearer in depth', () => {
    const area = shadowArea({ x: 10, y: 10, ppt: 48, tilt: 0.5 }, 960, 640, 2, { x0: 0, y0: 0, x1: 0, y1: 0, top: 0 });
    const m = new Float32Array(16);
    fitShadow(area, 2048, m, { texel: 0, depth: 0 });
    const clip = (x: number, y: number, z: number) => [0, 1, 2].map((r) => m[r] * x + m[r + 4] * y + m[r + 8] * z + m[r + 12]);
    for (const x of [area.x0, area.x1]) for (const y of [area.y0, area.y1]) for (const z of [0, area.top]) for (const v of clip(x, y, z)) expect(Math.abs(v)).toBeLessThanOrEqual(1);
    const ground = clip(10, 10, 0), caster = clip(10 + SUN[0], 10 + SUN[1], SUN[2]);
    expect(caster[0]).toBeCloseTo(ground[0], 4);
    expect(caster[1]).toBeCloseTo(ground[1], 4);
    expect(caster[2]).toBeLessThan(ground[2]);
  });
});

describe('gfx culling', () => {
  const box = emptyBounds();
  growBounds(box, -0.5, -0.5, 0);
  growBounds(box, 0.5, 0.5, 1);
  // 20 x 10 tiles in view round (0, 0).
  const camera = { x: 0, y: 0, ppt: 10, tilt: 0.5 };
  const seen = (x: number, y: number): boolean => inView(box, { model: 0, x, y, z: 0, heading: 0, team: 0 }, camera, 10, 5);

  it('keeps what can show and drops what cannot', () => {
    expect(seen(0, 0)).toBe(true);
    expect(seen(10.4, 0)).toBe(true);
    expect(seen(11, 0)).toBe(false);
    expect(seen(0, -7)).toBe(false);
  });

  it('keeps what leans or throws its shadow into the picture', () => {
    // Below the picture, but tall enough to rise into it.
    expect(seen(0, 5.9)).toBe(true);
    expect(seen(0, 6.2)).toBe(false);
    // Left of and above it: the shadow falls down and to the right.
    expect(seen(-11, 0)).toBe(true);
    expect(seen(0, -6.3)).toBe(true);
    expect(seen(11.2, 0)).toBe(false);
  });
});

/** A canvas whose WebGL2 context only counts what is made, deleted and drawn. */
function fakeCanvas() {
  const live: Record<string, number> = {};
  const listeners: Record<string, () => void> = {};
  const drawn: number[] = [];
  const context = new Proxy({} as Record<string, unknown>, {
    get(_, name: string) {
      if (/^[A-Z0-9_]+$/.test(name)) return 1;
      if (name.startsWith('drawingBuffer')) return 100;
      return (...args: unknown[]) => {
        const made = /^(create|delete)(\w+)$/.exec(name);
        if (made) {
          live[made[2]] = (live[made[2]] ?? 0) + (made[1] === 'create' ? 1 : -1);
          return {};
        }
        if (name === 'drawArraysInstanced') drawn.push(args[3] as number);
        return name === 'getProgramParameter' ? true : null;
      };
    },
  });
  const canvas = {
    width: 0,
    height: 0,
    style: {},
    getContext: () => context,
    addEventListener: (type: string, f: () => void) => (listeners[type] = f),
    removeEventListener: (type: string) => delete listeners[type],
    remove: () => undefined,
  };
  return { canvas: canvas as unknown as HTMLCanvasElement, live, listeners, drawn };
}

const square = mesh((m) => m.box(-50, -50, 50, 50, 0, 20, { colour: 0x808080 }));
const glows = [{ at: [0, 0, 20] as const, colour: 0xffffff, radius: 10 }];
const camera = { x: 0, y: 0, ppt: 10, tilt: 0.35 };

describe('gfx scene', () => {
  it('frees removed models and uses their ids again', () => {
    const { canvas, live } = fakeCanvas();
    const scene = GfxScene.create(canvas)!;
    const kept = scene.add(square, { glows });
    const before = { ...live };
    for (let i = 0; i < 3000; i++) {
      const id = scene.add(square, { glows: i % 2 ? glows : undefined });
      expect(id).toBe(kept + 1);
      scene.remove(id);
      scene.remove(id);
    }
    expect(live).toEqual(before);
  });

  it('draws only what is in view, and nothing of a removed model', () => {
    const { canvas, drawn } = fakeCanvas();
    const scene = GfxScene.create(canvas)!;
    const a = scene.add(square), b = scene.add(square);
    const items = [at(a, 0), at(a, 500), at(b, 1), at(b, 2)];
    scene.draw(200, 100, camera, items);
    expect(scene.stats.instances).toBe(3);
    expect(scene.stats.triangles).toBe((3 * square.count) / 3);
    scene.remove(b);
    drawn.length = 0;
    scene.draw(200, 100, camera, items);
    expect(scene.stats.instances).toBe(1);
    expect(drawn.every((n) => n === 1)).toBe(true);
    scene.draw(200, 100, camera, items, { count: 0, clear: 0x101010 });
    expect(scene.stats.instances).toBe(0);
  });

  it('redraws the shadows only when something that casts has moved', () => {
    const { canvas, drawn } = fakeCanvas();
    const scene = GfxScene.create(canvas)!;
    const solid = scene.add(square), flat = scene.add(square, { castShadow: false });
    const items = [at(solid, 0), at(flat, 1)];
    const draws = (): number => {
      drawn.length = 0;
      scene.draw(200, 100, camera, items);
      return drawn.length;
    };
    expect([draws(), draws()]).toEqual([3, 2]);
    items[1].x = 2;
    expect(draws()).toBe(2);
    items[0].x = 0.5;
    expect(draws()).toBe(3);
  });

  it('draws a rotor disc after the solid things, with a shadow only if it casts one', () => {
    const run = (castShadow: boolean): number[] => {
      const { canvas, drawn } = fakeCanvas();
      const scene = GfxScene.create(canvas)!;
      const disc = scene.add(square, { blur: true, castShadow }), solid = scene.add(square);
      scene.draw(200, 100, camera, [at(disc, 0), at(disc, 1), at(solid, 2)]);
      return drawn;
    };
    // Shadow map and colour for the solid one; then the ground shadow and the disc itself.
    expect(run(true)).toEqual([1, 1, 2, 2]);
    expect(run(false)).toEqual([1, 1, 2]);
  });

  it('says once when the context is lost, and not when disposed of', () => {
    let lost = 0;
    const one = fakeCanvas();
    const scene = GfxScene.create(one.canvas, { onLost: () => lost++ })!;
    const fire = one.listeners.webglcontextlost;
    fire();
    fire();
    expect([lost, scene.lost]).toEqual([1, true]);
    const two = fakeCanvas();
    const other = GfxScene.create(two.canvas, { onLost: () => lost++ })!;
    const late = two.listeners.webglcontextlost;
    other.dispose();
    late();
    expect(lost).toBe(1);
  });
});

describe('gfx crystal layer', () => {
  it('uploads again only what changed, and gives everything back', () => {
    const { canvas, live } = fakeCanvas();
    const scene = GfxScene.create(canvas)!;
    const before = { ...live };
    const layer = addCrystalLayer(scene, 3);
    layer.update([8, 40], [8, 40], [1, 1]);
    const first = [...layer.instances];
    layer.update([8, 40], [8, 40], [1, 1]);
    expect(layer.instances).toEqual(first);
    layer.update([8, 40], [8, 40], [1, 0.5]);
    expect(layer.instances.length).toBe(first.length);
    expect(layer.instances.filter((i) => i.x === 0 && i.y === 0).every((i) => first.includes(i))).toBe(true);
    layer.remove();
    expect(layer.instances).toHaveLength(0);
    for (const k of ['VertexArray', 'Buffer']) expect(live[k]).toBe(before[k] ?? 0);
  });
});
