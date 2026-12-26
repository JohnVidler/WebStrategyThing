/*
 * A small QR code encoder (ISO/IEC 18004): bytes only, error correction level M (about 15% may be damaged), versions 1
 * to 9, which is up to 180 bytes. Enough for a web address, and it saves a dependency. No DOM.
 */

/** Per version, from 1: error correction codewords in each block, and the number of blocks (level M). */
const EC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22];
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5];
/** Centres of the alignment marks along each axis. */
const ALIGN = [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46]];
const MAX_VERSION = 9;

/** Bits left for data and error correction once the fixed patterns are drawn. */
function rawBits(version: number): number {
  let bits = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const marks = ALIGN[version].length;
    bits -= (25 * marks - 10) * marks - 55;
    if (version >= 7) bits -= 36;
  }
  return bits;
}
const dataCodewords = (version: number): number => Math.floor(rawBits(version) / 8) - EC_PER_BLOCK[version] * BLOCKS[version];

/** Product in the field the code's error correction works in (GF(256), polynomial 0x11d). */
function multiply(a: number, b: number): number {
  let product = 0;
  for (let i = 7; i >= 0; i--) {
    product = (product << 1) ^ ((product >>> 7) * 0x11d);
    product ^= ((b >>> i) & 1) * a;
  }
  return product;
}

function divisor(degree: number): number[] {
  const result = new Array<number>(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) result[j] = multiply(result[j], root) ^ (result[j + 1] ?? 0);
    root = multiply(root, 2);
  }
  return result;
}

function remainder(data: readonly number[], by: readonly number[]): number[] {
  const result = by.map(() => 0);
  for (const byte of data) {
    const factor = byte ^ result.shift()!;
    result.push(0);
    by.forEach((c, i) => (result[i] ^= multiply(c, factor)));
  }
  return result;
}

/** The data with its header and padding, split into blocks, each with its error correction, and interleaved. */
function codewords(bytes: Uint8Array, version: number): number[] {
  const capacity = dataCodewords(version);
  const bits: number[] = [];
  const put = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  put(4, 4); // byte mode
  put(bytes.length, 8);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, capacity * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad);

  const count = BLOCKS[version];
  const by = divisor(EC_PER_BLOCK[version]);
  const short = Math.floor(capacity / count);
  const longFrom = count - (capacity % count); // the last blocks take the leftover codewords, one each
  const blocks: number[][] = [];
  for (let i = 0, at = 0; i < count; i++) {
    const size = short + (i >= longFrom ? 1 : 0);
    blocks.push(data.slice(at, (at += size)));
  }
  const out: number[] = [];
  for (let i = 0; i <= short; i++) for (const b of blocks) if (i < b.length) out.push(b[i]);
  const checks = blocks.map((b) => remainder(b, by));
  for (let i = 0; i < by.length; i++) for (const c of checks) out.push(c[i]);
  return out;
}

const MASKS: readonly ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** How hard a finished code is to read, by the standard's rules; the mask with the lowest score is used. */
function penalty(grid: readonly boolean[][]): number {
  const size = grid.length;
  let score = 0;
  let dark = 0;
  const lines = [...grid, ...grid.map((_, x) => grid.map((row) => row[x]))];
  for (const line of lines) {
    const text = line.map((d) => (d ? '1' : '0')).join('');
    for (const run of text.match(/0{5,}|1{5,}/g) ?? []) score += run.length - 2;
    // Looks like a corner mark.
    for (let i = 0; i + 11 <= size; i++) {
      const part = text.slice(i, i + 11);
      if (part === '10111010000' || part === '00001011101') score += 40;
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (grid[y][x]) dark++;
      if (x + 1 < size && y + 1 < size && grid[y][x] === grid[y][x + 1] && grid[y][x] === grid[y + 1][x] && grid[y][x] === grid[y + 1][x + 1]) score += 3;
    }
  }
  return score + Math.floor(Math.abs((dark * 20) / (size * size) - 10)) * 10;
}

/** The code for some text as rows of dark (true) and light modules, without the quiet border; undefined when it is too long. */
export function qrCode(text: string): boolean[][] | undefined {
  const bytes = new TextEncoder().encode(text);
  let version = 1;
  while (version <= MAX_VERSION && bytes.length + 2 > dataCodewords(version)) version++;
  if (version > MAX_VERSION) return undefined;

  const size = version * 4 + 17;
  const grid = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const fixed = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const set = (x: number, y: number, dark: boolean) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    grid[y][x] = dark;
    fixed[y][x] = true;
  };
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, ring !== 2 && ring !== 4);
      }
    }
  }
  const last = size - 7;
  for (const cx of ALIGN[version]) {
    for (const cy of ALIGN[version]) {
      if ((cx === 6 && cy === 6) || (cx === 6 && cy === last) || (cx === last && cy === 6)) continue; // corner marks
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }
  const drawFormat = (mask: number) => {
    // Level M is 0 in the top two bits, so the value is the mask itself.
    let check = mask;
    for (let i = 0; i < 10; i++) check = (check << 1) ^ ((check >>> 9) * 0x537);
    const bits = ((mask << 10) | check) ^ 0x5412;
    const bit = (i: number) => ((bits >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  drawFormat(0); // keeps the data off its place; the real one follows
  if (version >= 7) {
    let check = version;
    for (let i = 0; i < 12; i++) check = (check << 1) ^ ((check >>> 11) * 0x1f25);
    const bits = (version << 12) | check;
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, dark);
      set(b, a, dark);
    }
  }

  // Two columns at a time from the right, up and down in turn, round the fixed patterns.
  const words = codewords(bytes, version);
  let i = 0;
  let up = true;
  for (let right = size - 1; right >= 1; right -= 2, up = !up) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const y = up ? size - 1 - step : step;
      for (const x of [right, right - 1]) {
        if (fixed[y][x] || i >= words.length * 8) continue;
        grid[y][x] = ((words[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
        i++;
      }
    }
  }

  const flip = (mask: number) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && MASKS[mask](x, y)) grid[y][x] = !grid[y][x];
  };
  let best = 0;
  let lowest = Infinity;
  for (let mask = 0; mask < MASKS.length; mask++) {
    flip(mask);
    drawFormat(mask);
    const score = penalty(grid);
    if (score < lowest) {
      lowest = score;
      best = mask;
    }
    flip(mask); // undoes it
  }
  flip(best);
  drawFormat(best);
  return grid;
}

/** Light border a scanner needs round the code, in modules. */
const QUIET = 4;

/** A square with its corners cut, as on the game's panels and plates. */
const plate = (x: number, y: number, size: number, cut: number) =>
  `M${x + cut} ${y}h${size - 2 * cut}l${cut} ${cut}v${size - 2 * cut}l${-cut} ${cut}h${-(size - 2 * cut)}l${-cut} ${-cut}v${-(size - 2 * cut)}z`;

/**
 * The code as an SVG in the game's style: cut-cornered corner marks, coloured by `.qr` in style.css. Dark on light, since
 * many scanners cannot read the reverse. Undefined when the text is too long.
 */
export function qrSvg(text: string, label: string): string | undefined {
  const grid = qrCode(text);
  if (!grid) return undefined;
  const size = grid.length;
  const inMark = (x: number, y: number) => (x < 7 && y < 7) || (x >= size - 7 && y < 7) || (x < 7 && y >= size - 7);
  let modules = '';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!grid[y][x] || inMark(x, y)) continue;
      const from = x;
      while (x + 1 < size && grid[y][x + 1] && !inMark(x + 1, y)) x++;
      modules += `M${from} ${y}h${x + 1 - from}v1h${from - x - 1}z`; // a row of dark modules in one piece, so no seams show
    }
  }
  const corners = [[0, 0], [size - 7, 0], [0, size - 7]];
  const rings = corners.map(([x, y]) => plate(x, y, 7, 1) + plate(x + 1, y + 1, 5, 0.6)).join('');
  const cores = corners.map(([x, y]) => plate(x + 2, y + 2, 3, 0.6)).join('');
  return `<svg class="qr" viewBox="${-QUIET} ${-QUIET} ${size + 2 * QUIET} ${size + 2 * QUIET}" role="img" aria-label="${label}"><path class="qr-modules" shape-rendering="crispEdges" d="${modules}"/><path class="qr-rings" fill-rule="evenodd" d="${rings}"/><path class="qr-cores" d="${cores}"/></svg>`;
}
