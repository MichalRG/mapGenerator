import {
  NOISE_CONTINUITY_BOUND,
  NOISE_CONTINUITY_DISTANCE,
  createNoise2D,
  fractalNoise2D,
} from './noise';

const GRID_SIZE = 33;
const GRID_STEP = 0.37;

function gridPoints(): [number, number][] {
  const points: [number, number][] = [];
  for (let i = 0; i < GRID_SIZE; i++) {
    for (let j = 0; j < GRID_SIZE; j++) points.push([i * GRID_STEP, j * GRID_STEP]);
  }
  return points;
}

const SAMPLE_5: [number, number][] = [
  [0.5, 0.5],
  [1.3, 2.7],
  [10.1, -3.3],
  [-4.6, 7.9],
  [100.25, 100.75],
];

describe('createNoise2D', () => {
  it('returns finite values in [0, 1] on the 33 x 33 grid with step 0.37', () => {
    const noise = createNoise2D(1);
    for (const [x, y] of gridPoints()) {
      const v = noise(x, y);
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('returns finite values in [0, 1] at large and negative coordinates', () => {
    const noise = createNoise2D(20261116);
    const points: [number, number][] = [
      [1e9, -1e9],
      [-12345.67, 9876.5],
      [-0.5, -0.5],
      [-1e6, 1e6],
      [0, 0],
    ];
    for (const [x, y] of points) {
      const v = noise(x, y);
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('returns 0 for NaN input', () => {
    const noise = createNoise2D(5);
    expect(noise(Number.NaN, 1)).toBe(0);
    expect(noise(1, Number.NaN)).toBe(0);
    expect(noise(Number.NaN, Number.NaN)).toBe(0);
  });

  it('returns 0 for Infinity input', () => {
    const noise = createNoise2D(5);
    expect(noise(Infinity, 1)).toBe(0);
    expect(noise(1, Infinity)).toBe(0);
  });

  it('returns 0 for -Infinity input', () => {
    const noise = createNoise2D(5);
    expect(noise(-Infinity, 1)).toBe(0);
    expect(noise(1, -Infinity)).toBe(0);
  });

  it('gives bit-identical values for two factories with the same seed', () => {
    const a = createNoise2D(42);
    const b = createNoise2D(42);
    for (const [x, y] of gridPoints()) {
      expect(Object.is(a(x, y), b(x, y))).toBe(true);
    }
  });

  it('gives the same value when the same point is sampled twice', () => {
    const noise = createNoise2D(9);
    const first = noise(3.21, 4.56);
    noise(100.1, 200.2);
    expect(Object.is(noise(3.21, 4.56), first)).toBe(true);
  });

  it('is not constant over the sample grid', () => {
    const noise = createNoise2D(1);
    const values = new Set<number>();
    for (const [x, y] of gridPoints()) values.add(noise(x, y));
    expect(values.size).toBeGreaterThanOrEqual(2);
  });

  it('exports the continuity constants 0.001 and 0.01', () => {
    expect(NOISE_CONTINUITY_DISTANCE).toBe(0.001);
    expect(NOISE_CONTINUITY_BOUND).toBe(0.01);
  });

  it('is continuous along x at every sample-grid point', () => {
    for (const seed of [1, 42]) {
      const noise = createNoise2D(seed);
      for (const [x, y] of gridPoints()) {
        expect(Math.abs(noise(x + 0.001, y) - noise(x, y))).toBeLessThan(0.01);
      }
    }
  });

  it('is continuous along y at every sample-grid point', () => {
    for (const seed of [1, 42]) {
      const noise = createNoise2D(seed);
      for (const [x, y] of gridPoints()) {
        expect(Math.abs(noise(x, y + 0.001) - noise(x, y))).toBeLessThan(0.01);
      }
    }
  });

  it('gives different values for the seeds 1 and 2 at at least one of 5 sample points', () => {
    const a = createNoise2D(1);
    const b = createNoise2D(2);
    expect(SAMPLE_5.some(([x, y]) => a(x, y) !== b(x, y))).toBe(true);
  });
});

describe('fractalNoise2D', () => {
  it('stays in [0, 1] on the grid for 1 to 6 octaves with persistence 0.5', () => {
    const noise = createNoise2D(3);
    for (let octaves = 1; octaves <= 6; octaves++) {
      for (const [x, y] of gridPoints()) {
        const v = fractalNoise2D(noise, x, y, octaves, 0.5);
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });

  it('is deterministic for the same seed and arguments', () => {
    const a = createNoise2D(11);
    const b = createNoise2D(11);
    for (const [x, y] of gridPoints()) {
      expect(Object.is(fractalNoise2D(a, x, y, 4, 0.5), fractalNoise2D(b, x, y, 4, 0.5))).toBe(true);
    }
  });

  it('equals the plain noise value when there is one octave', () => {
    const noise = createNoise2D(8);
    for (const [x, y] of gridPoints()) {
      expect(Object.is(fractalNoise2D(noise, x, y, 1, 0.5), noise(x, y))).toBe(true);
    }
  });

  it('differs from the plain noise value at some grid points when there are several octaves', () => {
    const noise = createNoise2D(8);
    let differing = 0;
    for (const [x, y] of gridPoints()) {
      if (fractalNoise2D(noise, x, y, 4, 0.5) !== noise(x, y)) differing++;
    }
    expect(differing).toBeGreaterThan(100);
  });

  it('is not constant over the sample grid with several octaves', () => {
    const noise = createNoise2D(8);
    const values = new Set<number>();
    for (const [x, y] of gridPoints()) values.add(fractalNoise2D(noise, x, y, 3, 0.5));
    expect(values.size).toBeGreaterThanOrEqual(2);
  });

  it('stays in [0, 1] at large and negative coordinates', () => {
    const noise = createNoise2D(8);
    for (const [x, y] of [
      [1e6, -1e6],
      [-12345.67, 9876.5],
      [-0.5, -0.5],
    ]) {
      const v = fractalNoise2D(noise, x, y, 5, 0.5);
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
});
