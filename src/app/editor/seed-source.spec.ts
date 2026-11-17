import { TestBed } from '@angular/core/testing';
import { MAX_SEED, MIN_SEED } from '../map/generation-options';
import { SeedSource, randomSeed } from './seed-source';

function inRange(n: number): boolean {
  return Number.isInteger(n) && n >= MIN_SEED && n <= MAX_SEED;
}

describe('randomSeed', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('uses crypto.getRandomValues when it is available', () => {
    const getRandomValues = vi.fn(<T extends ArrayBufferView>(array: T): T => {
      (array as unknown as Uint32Array)[0] = 123456789;
      return array;
    });
    const random = vi.fn(() => 0.5);
    expect(randomSeed({ getRandomValues } as unknown as Crypto, random)).toBe(123456789);
    expect(getRandomValues).toHaveBeenCalledTimes(1);
    expect(random).not.toHaveBeenCalled();
  });

  it('returns the largest seed when crypto supplies 4294967295', () => {
    const crypto = {
      getRandomValues: <T extends ArrayBufferView>(array: T): T => {
        (array as unknown as Uint32Array)[0] = 4294967295;
        return array;
      },
    } as unknown as Crypto;
    expect(randomSeed(crypto, () => 0)).toBe(MAX_SEED);
  });

  it('returns the smallest seed when crypto supplies 0', () => {
    const crypto = {
      getRandomValues: <T extends ArrayBufferView>(array: T): T => {
        (array as unknown as Uint32Array)[0] = 0;
        return array;
      },
    } as unknown as Crypto;
    expect(randomSeed(crypto, () => 0.9)).toBe(MIN_SEED);
  });

  it('falls back to Math.random when getRandomValues throws', () => {
    const crypto = {
      getRandomValues: () => {
        throw new Error('no entropy');
      },
    } as unknown as Crypto;
    const random = vi.fn(() => 0.5);
    const seed = randomSeed(crypto, random);
    expect(inRange(seed)).toBe(true);
    expect(random).toHaveBeenCalled();
  });

  it('falls back to Math.random when crypto is undefined', () => {
    const random = vi.fn(() => 0.25);
    const seed = randomSeed(undefined, random);
    expect(inRange(seed)).toBe(true);
    expect(random).toHaveBeenCalled();
  });

  it('falls back to Math.random when getRandomValues is missing from the crypto object', () => {
    const random = vi.fn(() => 0.75);
    const seed = randomSeed({} as unknown as Crypto, random);
    expect(inRange(seed)).toBe(true);
    expect(random).toHaveBeenCalled();
  });

  it('falls back to Math.random when getRandomValues is not a function', () => {
    const seed = randomSeed({ getRandomValues: 5 } as unknown as Crypto, () => 0.1);
    expect(inRange(seed)).toBe(true);
  });

  it('keeps the result in range when the Math.random fallback returns NaN', () => {
    expect(inRange(randomSeed(undefined, () => Number.NaN))).toBe(true);
  });

  it('keeps the result in range when the Math.random fallback returns 1', () => {
    expect(inRange(randomSeed(undefined, () => 1))).toBe(true);
  });

  it('keeps the result in range when the Math.random fallback returns a negative number', () => {
    expect(inRange(randomSeed(undefined, () => -3))).toBe(true);
  });

  it('never throws when both the crypto and the random fallback misbehave', () => {
    const crypto = {
      getRandomValues: () => {
        throw new Error('no entropy');
      },
    } as unknown as Crypto;
    let seed = -1;
    expect(() => {
      seed = randomSeed(crypto, () => Number.POSITIVE_INFINITY);
    }).not.toThrow();
    expect(inRange(seed)).toBe(true);
  });

  it('returns an integer in range with the real globals', () => {
    for (let i = 0; i < 20; i++) expect(inRange(randomSeed())).toBe(true);
  });

  it('uses the global crypto.getRandomValues by default', () => {
    const spy = vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation(((array: Uint32Array) => {
      array[0] = 4242;
      return array;
    }) as never);
    expect(randomSeed()).toBe(4242);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('falls back to the real Math.random when the global getRandomValues throws', () => {
    vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((() => {
      throw new Error('forced failure');
    }) as never);
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const seed = randomSeed();
    expect(random).toHaveBeenCalled();
    expect(inRange(seed)).toBe(true);
  });
});

describe('SeedSource', () => {
  it('is provided in root and returns an integer seed in range from next()', () => {
    const source = TestBed.inject(SeedSource);
    for (let i = 0; i < 10; i++) expect(inRange(source.next())).toBe(true);
  });

  it('can be replaced through a TestBed provider', () => {
    const next = vi.fn(() => 77);
    TestBed.configureTestingModule({ providers: [{ provide: SeedSource, useValue: { next } }] });
    expect(TestBed.inject(SeedSource).next()).toBe(77);
    expect(next).toHaveBeenCalledTimes(1);
  });
});
