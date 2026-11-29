import { createPrng, hash2 } from './prng';

export interface SettlementNameRun {
  text: string;
  size: number;
  bold: boolean;
}

/** Signed ink extents relative to the centred, middle-baseline anchor, including halo. */
export interface SettlementNameBounds extends SettlementNameRun {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function settlementNameRuns(seed: number): SettlementNameRun[] {
  const random = createPrng(hash2(seed, 44, 0));
  const runs: SettlementNameRun[] = [];
  for (let i = 0; i < 20; i++) {
    const text =
      START[Math.floor(random.next() * START.length)] +
      MIDDLE[Math.floor(random.next() * MIDDLE.length)] +
      END[Math.floor(random.next() * END.length)];
    for (const [size, bold] of [
      [24, true],
      [18, false],
      [14, false],
    ] as const)
      if (
        !runs.some((r) => r.text === text && r.size === size && r.bold === bold)
      )
        runs.push({ text, size, bold });
  }
  return runs;
}

export function settlementNameTexts(seed: number): string[] {
  const random = createPrng(hash2(seed, 44, 0));
  return Array.from(
    { length: 20 },
    () =>
      START[Math.floor(random.next() * START.length)] +
      MIDDLE[Math.floor(random.next() * MIDDLE.length)] +
      END[Math.floor(random.next() * END.length)],
  );
}

export function validSettlementNameBounds(
  seed: number,
  value: unknown,
): value is SettlementNameBounds[] {
  if (!Array.isArray(value) || value.length > 60) return false;
  const runs = settlementNameRuns(seed);
  if (value.length !== runs.length) return false;
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'object' || item === null) return false;
    const { text, size, bold, left, top, right, bottom } = item;
    if (
      !runs.some((r) => r.text === text && r.size === size && r.bold === bold)
    )
      return false;
    if (
      ![left, top, right, bottom].every(
        (n) => typeof n === 'number' && Number.isFinite(n),
      ) ||
      left >= right ||
      top >= bottom
    )
      return false;
    const key = `${text}|${size}|${bold}`;
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

/** Rounded-up Chromium Canvas/SVG union for all 960 names in the system-serif vocabulary. */
export function referenceSettlementNameBounds(
  seed: number,
): SettlementNameBounds[] {
  return settlementNameRuns(seed).map((run) => ({
    ...run,
    left: -REFERENCE[run.size].halfWidth,
    right: REFERENCE[run.size].halfWidth,
    top: -REFERENCE[run.size].halfHeight,
    bottom: REFERENCE[run.size].halfHeight,
  }));
}

const REFERENCE: Record<number, { halfWidth: number; halfHeight: number }> = {
  24: { halfWidth: 86, halfHeight: 16 },
  18: { halfWidth: 64, halfHeight: 12 },
  14: { halfWidth: 50, halfHeight: 10 },
};

const START = [
  'Ael',
  'Dun',
  'Thal',
  'Val',
  'Eld',
  'Mor',
  'Caer',
  'Nor',
  'Bel',
  'Syl',
  'Ar',
  'Fen',
];
const MIDDLE = ['o', 'a', 'en', 'ir', 'al', 'wyn', 'e', 'or'];
const END = [
  'ria',
  'mere',
  'haven',
  'hold',
  'ford',
  'wick',
  'dor',
  'dale',
  'mar',
  'ath',
];
