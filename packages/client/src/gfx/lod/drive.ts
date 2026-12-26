/** Which running gear a design has, matching the choice the full models make, and the size that goes with it. */
import { lookOf, type Look } from '../../art';
import { bodyOf, type Body, type Drive, type Size } from '../units/drives';

export function driveOf(parts: readonly string[], look: Look = lookOf(parts)): Drive {
  if (look.motor === 'rotor') return 'rotor';
  if (look.motor === 'legs') return 'legs';
  if (look.motor === 'huge') return 'bigTracks';
  if (parts.includes('motor.hover')) return 'hover';
  if (parts.includes('motor.amphibious')) return 'amphibious';
  if (look.motor === 'large') return 'tracks';
  if (parts.includes('motor.turbo')) return 'turbo';
  return look.motor === 'small' ? 'wheels' : 'none';
}

export function frameOf(look: Look, drive: Drive): { size: Size; body: Body } {
  const size: Size = { r: Math.max(12, look.radius * 100), tier: Math.max(0, Math.min(5, look.size)), long: look.long };
  return { size, body: bodyOf(drive, size) };
}
