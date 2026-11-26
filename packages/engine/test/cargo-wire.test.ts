import { describe, expect, it } from 'vitest';
import { applyTick, Cargo, encodeTick, GAME_COMPONENTS, Interest, World } from '../src';

/** A harvester's fill is drawn from `Cargo.amount`, which is already a networked component: it must round-trip, arrive as a delta, and obey fog. */
describe('cargo on the wire', () => {
  it('replicates only for units the client can see, and only when it changes', () => {
    const world = new World(GAME_COMPONENTS);
    const cargo = world.store(Cargo);
    const mine = world.create();
    const hidden = world.create();
    cargo.add(mine, { amount: 12 });
    cargo.add(hidden, { amount: 30 });

    const mirror = new World(GAME_COMPONENTS);
    const interest = new Interest();
    const view = interest.reset(new Set([mine]));
    applyTick(mirror, encodeTick(world, 1, [], true, view));
    mirror.flush();
    world.flush();
    expect(mirror.store(Cargo).has(mine)).toBe(true);
    expect(mirror.store(Cargo).f.amount[mine]).toBe(12);
    expect(mirror.store(Cargo).has(hidden)).toBe(false); // an unseen truck's load does not leak

    // A quiet tick sends nothing for it; a change sends just that unit.
    const quiet = encodeTick(world, 2, [], false, interest.update(new Set([mine]), []));
    cargo.f.amount[mine] = 40;
    cargo.markChanged(mine);
    cargo.f.amount[hidden] = 31;
    cargo.markChanged(hidden);
    const delta = encodeTick(world, 3, [], false, interest.update(new Set([mine]), []));
    expect(delta.byteLength).toBeGreaterThan(quiet.byteLength);
    applyTick(mirror, delta);
    expect(mirror.store(Cargo).f.amount[mine]).toBe(40);
    expect(mirror.store(Cargo).has(hidden)).toBe(false);
  });
});
