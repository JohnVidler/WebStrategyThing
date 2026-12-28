/** Stencilled numbers, painted on the mothership's pods and crew modules as flat strokes just proud of the surface. */
import type { MeshBuilder, Point } from './builder';

/** A seven-segment figure's strokes as [left, bottom, right, top], in a box 4 wide and 7 high. */
const STROKES = {
  a: [0, 6, 4, 7], B: [3, 0, 4, 7], E: [0, 0, 1, 7], b: [3, 3.5, 4, 7], c: [3, 0, 4, 3.5], d: [0, 0, 4, 1], e: [0, 0, 1, 3.5], f: [0, 3.5, 1, 7], g: [0, 3, 4, 4],
} as const;
const FIGURES = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg'];
const PAINT = { colour: 0xd8dde4, rim: false } as const;

/**
 * Paints `text` (figures only) `height` ship px high, centred on a flat surface. `place` turns a spot on it (`u` to the
 * reader's right, `v` up, px from the middle) into ship space; `out` points away from the surface.
 */
export function paintNumber(m: MeshBuilder, text: string, height: number, place: (u: number, v: number) => Point, out: Point): void {
  const k = height / 7;
  const wide = text.length * 4 + (text.length - 1) * 1.5;
  [...text].forEach((figure, i) => {
    const left = i * 5.5 - wide / 2;
    // Two halves of one side are one stroke: the same paint for fewer triangles.
    let strokes: string = FIGURES[Number(figure)];
    for (const [upper, lower, whole] of [['b', 'c', 'B'], ['f', 'e', 'E']]) {
      if (strokes.includes(upper) && strokes.includes(lower)) strokes = strokes.replace(upper, whole).replace(lower, '');
    }
    for (const stroke of strokes) {
      const [x0, y0, x1, y1] = STROKES[stroke as keyof typeof STROKES];
      m.face([[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => place((left + x) * k, (y - 3.5) * k)), out, PAINT);
    }
  });
}
