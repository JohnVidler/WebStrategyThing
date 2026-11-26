import { describe, expect, it } from 'vitest';
import { cargoFillLevel, isTruck, lookOf, lumpsAtLevel, TRUCK_FILL_LEVELS } from '../src/art';

describe('harvester trucks', () => {
  const base = ['chassis.medium', 'cpu.basic', 'motor.small'];

  it('is a truck only when it carries and does nothing else', () => {
    expect(isTruck(lookOf([...base, 'cargo.bay']))).toBe(true);
    expect(isTruck(lookOf([...base, 'cargo.hold']))).toBe(true);
    expect(isTruck(lookOf(['chassis.medium', 'cpu.basic', 'motor.large', 'cargo.bay']))).toBe(true); // tracks
    expect(isTruck(lookOf(['chassis.medium', 'cpu.basic', 'rotor', 'cargo.bay']))).toBe(true); // flyer
    expect(isTruck(lookOf([...base, 'cargo.bay', 'gun.light']))).toBe(false); // ammo cargo on a fighter
    expect(isTruck(lookOf([...base, 'cargo.bay', 'build.arm']))).toBe(false); // builder
    expect(isTruck(lookOf([...base, 'repair.beam']))).toBe(false);
    expect(isTruck(lookOf(base))).toBe(false); // nothing to haul
    expect(isTruck(lookOf(['frame.medium', 'cargo.bay']))).toBe(false); // buildings are not trucks
  });

  it('quantises the fill into discrete levels', () => {
    expect(cargoFillLevel(0, 8)).toBe(0);
    expect(cargoFillLevel(1, 100)).toBe(1); // anything aboard shows
    expect(cargoFillLevel(2, 10)).toBe(1);
    expect(cargoFillLevel(4, 10)).toBe(2);
    expect(cargoFillLevel(6, 10)).toBe(3);
    expect(cargoFillLevel(8, 10)).toBe(4);
    expect(cargoFillLevel(9, 10)).toBe(4); // not yet full
    expect(cargoFillLevel(10, 10)).toBe(TRUCK_FILL_LEVELS);
    expect(cargoFillLevel(99, 10)).toBe(TRUCK_FILL_LEVELS); // clamped
    expect(cargoFillLevel(5, 0)).toBe(0); // no capacity known
    expect(cargoFillLevel(NaN, 10)).toBe(0);
    expect(cargoFillLevel(-3, 10)).toBe(0);
  });

  it('shows more lumps as the level rises, all of them at 5', () => {
    const counts = [0, 1, 2, 3, 4, 5].map((lv) => lumpsAtLevel(lv, 15));
    expect(counts).toEqual([0, 3, 6, 9, 12, 15]);
    for (let i = 1; i < counts.length; i++) expect(counts[i]).toBeGreaterThan(counts[i - 1]);
    expect(lumpsAtLevel(1, 2)).toBeGreaterThanOrEqual(1);
  });
});
