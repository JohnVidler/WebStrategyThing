/** A countdown to the server closing the match, as "29:59" (rounded up, so it reaches 0:00 only at the end). */
export function clockText(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
