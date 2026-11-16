import { createPrng, hash2 } from './prng';

const UINT32_COUNT = 4294967296;

function drawUint32(seed: number, count: number): number[] {
  const prng = createPrng(seed);
  const values: number[] = [];
  for (let i = 0; i < count; i++) values.push(prng.nextUint32());
  return values;
}

function drawFloats(seed: number, count: number): number[] {
  const prng = createPrng(seed);
  const values: number[] = [];
  for (let i = 0; i < count; i++) values.push(prng.next());
  return values;
}

function firstValuesDiffer(a: number, b: number): void {
  expect(createPrng(a).next()).not.toBe(createPrng(b).next());
}

describe('createPrng', () => {
  it('returns next() values in [0, 1) over 1000 draws', () => {
    for (const value of drawFloats(12345, 1000)) {
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('returns nextUint32() integers in [0, 4294967295] over 1000 draws', () => {
    for (const value of drawUint32(12345, 1000)) {
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(4294967295);
    }
  });

  it('computes next() as nextUint32() / 4294967296 for generators with the same seed', () => {
    const floats = createPrng(777);
    const ints = createPrng(777);
    for (let i = 0; i < 200; i++) {
      expect(floats.next()).toBe(ints.nextUint32() / UINT32_COUNT);
    }
  });

  it('gives the same first 1000 values for the same seed', () => {
    const a = createPrng(42);
    const b = createPrng(42);
    for (let i = 0; i < 1000; i++) {
      expect(Object.is(a.next(), b.next())).toBe(true);
    }
  });

  it('gives the same first 1000 integers for the same seed', () => {
    const a = drawUint32(20261116, 1000);
    const b = drawUint32(20261116, 1000);
    for (let i = 0; i < 1000; i++) {
      expect(a[i]).toBe(b[i]);
    }
  });

  it('works with seed 0 and gives varied in-range values', () => {
    const values = drawFloats(0, 1000);
    for (const v of values) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    expect(new Set(values).size).toBeGreaterThan(1);
  });

  it('works with seed 4294967295 and gives varied in-range values', () => {
    const values = drawFloats(4294967295, 1000);
    for (const v of values) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    expect(new Set(values).size).toBeGreaterThan(1);
  });

  it('gives different first values for the seeds 0 and 1', () => {
    firstValuesDiffer(0, 1);
  });

  it('gives different first values for the seeds 1 and 2', () => {
    firstValuesDiffer(1, 2);
  });

  it('gives different first values for the seeds 42 and 4294967295', () => {
    firstValuesDiffer(42, 4294967295);
  });

  it('gives different first values for the seeds 20261116 and 20261117', () => {
    firstValuesDiffer(20261116, 20261117);
  });

  it('spreads 1000 draws over both halves of the unit interval', () => {
    const values = drawFloats(99, 1000);
    const low = values.filter((v) => v < 0.5).length;
    expect(low).toBeGreaterThan(300);
    expect(low).toBeLessThan(700);
  });
});

describe('hash2', () => {
  it('returns equal values for equal inputs', () => {
    expect(hash2(1, 2, 3)).toBe(hash2(1, 2, 3));
    expect(hash2(20261116, -5, 99)).toBe(hash2(20261116, -5, 99));
    expect(hash2(0, 0, 0)).toBe(hash2(0, 0, 0));
  });

  it('returns integers in [0, 4294967295]', () => {
    for (let x = -10; x <= 10; x++) {
      for (let y = -10; y <= 10; y++) {
        const h = hash2(42, x, y);
        expect(Number.isInteger(h)).toBe(true);
        expect(h).toBeGreaterThanOrEqual(0);
        expect(h).toBeLessThanOrEqual(4294967295);
      }
    }
  });

  it('gives many distinct values over a 16 x 16 lattice block', () => {
    const seen = new Set<number>();
    for (let x = 0; x < 16; x++) {
      for (let y = 0; y < 16; y++) seen.add(hash2(7, x, y));
    }
    expect(seen.size).toBeGreaterThan(250);
  });

  it('gives different values for different seeds at some lattice points', () => {
    let differing = 0;
    for (let x = 0; x < 8; x++) {
      for (let y = 0; y < 8; y++) {
        if (hash2(1, x, y) !== hash2(2, x, y)) differing++;
      }
    }
    expect(differing).toBeGreaterThan(50);
  });

  it('does not treat swapped x and y as the same point', () => {
    let differing = 0;
    for (let x = 1; x < 8; x++) {
      for (let y = 0; y < x; y++) {
        if (hash2(3, x, y) !== hash2(3, y, x)) differing++;
      }
    }
    expect(differing).toBeGreaterThan(20);
  });
});
