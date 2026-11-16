import { generateLandmass, type GeneratedLandmass } from '../map/landmass';
import { validateGenerationOptions, type GenerationOptions } from '../map/generation-options';
import { handleGenerationRequest, type LandmassGenerator } from './generation-protocol';

/** Loose view of a response, so specs never rely on the union narrowing of the new types. */
interface Loose {
  id: number;
  ok: boolean;
  error?: unknown;
  columns?: number;
  rows?: number;
  terrain?: Uint8Array;
  biome?: Uint8Array;
  symbols?: unknown;
}

const SLOW = 60000;

function call(message: unknown, generator?: LandmassGenerator): Loose {
  const response: unknown = generator ? handleGenerationRequest(message, generator) : handleGenerationRequest(message);
  return response as Loose;
}

function request(partial: object = {}): Record<string, unknown> {
  return {
    id: 7,
    options: { seed: 11, style: 'islands', landAmount: 0.4, decorate: true },
    width: 256,
    height: 192,
    ...partial,
  };
}

function bytesEqual(a: Uint8Array | undefined, b: Uint8Array): boolean {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function expected(options: unknown, width: number, height: number): GeneratedLandmass {
  const validated = validateGenerationOptions(options);
  if (!validated.ok) throw new Error('the spec options must be valid');
  return generateLandmass(validated.options, { width, height });
}

function stubLandmass(): GeneratedLandmass {
  return { columns: 2, rows: 2, terrain: new Uint8Array(4), biome: new Uint8Array(4), symbols: [] };
}

function expectFailure(r: Loose, id: number): void {
  expect(r.ok).toBe(false);
  expect(r.id).toBe(id);
  expect(typeof r.error).toBe('string');
  expect((r.error as string).length).toBeGreaterThan(0);
  expect('terrain' in r).toBe(false);
  expect('biome' in r).toBe(false);
}

describe('handleGenerationRequest success', () => {
  it('returns the generator result for a well-formed request at 256 x 192', () => {
    const r = call(request());
    const want = expected(request()['options'], 256, 192);
    expect(r.ok).toBe(true);
    expect(r.id).toBe(7);
    expect(r.columns).toBe(want.columns);
    expect(r.rows).toBe(want.rows);
    expect(r.symbols).toEqual(want.symbols);
    expect(r.terrain).toBeInstanceOf(Uint8Array);
    expect(r.biome).toBeInstanceOf(Uint8Array);
    expect(bytesEqual(r.terrain, want.terrain)).toBe(true);
    expect(bytesEqual(r.biome, want.biome)).toBe(true);
  }, SLOW);

  it('returns the generator result for a well-formed request at 300 x 200', () => {
    const message = request({ id: 0, width: 300, height: 200, options: { seed: 3, style: 'archipelago', landAmount: 0.3, decorate: true } });
    const r = call(message);
    const want = expected(message['options'], 300, 200);
    expect(r.ok).toBe(true);
    expect(r.id).toBe(0);
    expect(r.columns).toBe(75);
    expect(r.rows).toBe(50);
    expect(r.symbols).toEqual(want.symbols);
    expect(bytesEqual(r.terrain, want.terrain)).toBe(true);
    expect(bytesEqual(r.biome, want.biome)).toBe(true);
  }, SLOW);

  it('applies the option defaults the validator applies when only a seed is given', () => {
    const r = call(request({ options: { seed: 5 } }));
    const want = expected({ seed: 5, style: 'continents', landAmount: 0.4, decorate: true }, 256, 192);
    expect(r.ok).toBe(true);
    expect(bytesEqual(r.terrain, want.terrain)).toBe(true);
    expect(bytesEqual(r.biome, want.biome)).toBe(true);
    expect(r.symbols).toEqual(want.symbols);
  }, SLOW);

  it('returns no symbols when decorate is false', () => {
    const r = call(request({ options: { seed: 5, decorate: false } }));
    expect(r.ok).toBe(true);
    expect(r.symbols).toEqual([]);
  }, SLOW);

  it('returns fresh buffers on every call so a worker can transfer them', () => {
    const a = call(request());
    const b = call(request());
    expect(a.terrain?.buffer).not.toBe(b.terrain?.buffer);
    expect(a.biome?.buffer).not.toBe(b.biome?.buffer);
    expect(a.terrain?.buffer).not.toBe(a.biome?.buffer);
  }, SLOW);

  it('passes the validated options and the size to the generator and returns its result', () => {
    const generator = vi.fn<LandmassGenerator>(() => stubLandmass());
    const r = call(request({ id: 4, width: 1, height: 8192, options: { seed: 9 } }), generator);
    expect(generator).toHaveBeenCalledTimes(1);
    expect(generator.mock.calls[0][0]).toEqual({ seed: 9, style: 'continents', landAmount: 0.4, decorate: true });
    expect(generator.mock.calls[0][1]).toEqual({ width: 1, height: 8192 });
    expect(r.ok).toBe(true);
    expect(r.id).toBe(4);
    expect(r.columns).toBe(2);
    expect(r.rows).toBe(2);
    expect(r.terrain).toBeInstanceOf(Uint8Array);
    expect(r.symbols).toEqual([]);
  });
});

describe('handleGenerationRequest invalid options', () => {
  function rejects(options: unknown): void {
    const generator = vi.fn<LandmassGenerator>(() => stubLandmass());
    const r = call(request({ options }), generator);
    expectFailure(r, 7);
    expect(generator).not.toHaveBeenCalled();
  }

  it('rejects options without a seed and does not call the generator', () => {
    rejects({ style: 'islands' });
  });

  it('rejects the style volcano and does not call the generator', () => {
    rejects({ seed: 1, style: 'volcano' });
  });

  it('rejects options with an unknown key and does not call the generator', () => {
    rejects({ seed: 1, extra: true });
  });

  it('rejects options that are null and do not call the generator', () => {
    rejects(null);
  });

  it('rejects a land amount outside the range and does not call the generator', () => {
    rejects({ seed: 1, landAmount: 0.9 });
  });

  it('rejects a request without an options member and does not call the generator', () => {
    const generator = vi.fn<LandmassGenerator>(() => stubLandmass());
    const message = request();
    delete message['options'];
    expectFailure(call(message, generator), 7);
    expect(generator).not.toHaveBeenCalled();
  });
});

describe('handleGenerationRequest invalid sizes', () => {
  function rejects(partial: object): void {
    const generator = vi.fn<LandmassGenerator>(() => stubLandmass());
    const r = call(request(partial), generator);
    expectFailure(r, 7);
    expect(generator).not.toHaveBeenCalled();
  }

  it('rejects a width of 0', () => {
    rejects({ width: 0 });
  });

  it('rejects a width of 1.5', () => {
    rejects({ width: 1.5 });
  });

  it('rejects a width of 8193', () => {
    rejects({ width: 8193 });
  });

  it('rejects a width given as the string 2048', () => {
    rejects({ width: '2048' });
  });

  it('rejects a height of 0', () => {
    rejects({ height: 0 });
  });

  it('rejects a height of NaN', () => {
    rejects({ height: NaN });
  });

  it('rejects a height of 8193', () => {
    rejects({ height: 8193 });
  });

  it('rejects a request without a width', () => {
    const generator = vi.fn<LandmassGenerator>(() => stubLandmass());
    const message = request();
    delete message['width'];
    expectFailure(call(message, generator), 7);
    expect(generator).not.toHaveBeenCalled();
  });
});

describe('handleGenerationRequest generator failure', () => {
  it('returns an error response when the generator throws an Error', () => {
    const generator = vi.fn<LandmassGenerator>(() => {
      throw new Error('generator exploded');
    });
    const r = call(request({ id: 12 }), generator);
    expectFailure(r, 12);
    expect(generator).toHaveBeenCalledTimes(1);
  });

  it('returns an error response when the generator throws a string', () => {
    const generator = vi.fn<LandmassGenerator>(() => {
      throw 'boom';
    });
    expectFailure(call(request({ id: 13 }), generator), 13);
  });

  it('returns an error response when the generator throws a non-Error object', () => {
    const generator = vi.fn<LandmassGenerator>(() => {
      throw { reason: 'odd' };
    });
    expectFailure(call(request({ id: 14 }), generator), 14);
  });
});

describe('handleGenerationRequest unusable ids', () => {
  function unusable(message: unknown): void {
    expectFailure(call(message), -1);
  }

  it('answers id -1 for a null message', () => {
    unusable(null);
  });

  it('answers id -1 for an undefined message', () => {
    unusable(undefined);
  });

  it('answers id -1 for a number message', () => {
    unusable(5);
  });

  it('answers id -1 for a string message', () => {
    unusable('x');
  });

  it('answers id -1 for an array message', () => {
    unusable([]);
  });

  it('answers id -1 for an array message that carries valid request members', () => {
    unusable(Object.assign([], request()));
  });

  it('answers id -1 for an empty object', () => {
    unusable({});
  });

  it('answers id -1 for a request without an id member', () => {
    const message = request();
    delete message['id'];
    unusable(message);
  });

  it('answers id -1 for the string id a', () => {
    unusable(request({ id: 'a' }));
  });

  it('answers id -1 for a numeric string id', () => {
    unusable(request({ id: '3' }));
  });

  it('answers id -1 for an id of NaN', () => {
    unusable(request({ id: NaN }));
  });

  it('answers id -1 for an id of Infinity', () => {
    unusable(request({ id: Infinity }));
  });

  it('answers id -1 for a negative id', () => {
    unusable(request({ id: -1 }));
  });

  it('answers id -1 for a non-integer id', () => {
    unusable(request({ id: 1.5 }));
  });

  it('does not call the generator for an unusable id', () => {
    const generator = vi.fn<LandmassGenerator>(() => stubLandmass());
    expectFailure(call(request({ id: -4 }), generator), -1);
    expect(generator).not.toHaveBeenCalled();
  });

  it('answers id -1 without throwing when the id getter throws', () => {
    const message = {
      get id(): number {
        throw new Error('hostile id');
      },
      options: { seed: 1 },
      width: 64,
      height: 64,
    };
    expect(() => handleGenerationRequest(message)).not.toThrow();
    unusable(message);
  });

  it('returns a failure without throwing when the options getter throws', () => {
    const message = {
      id: 3,
      get options(): unknown {
        throw new Error('hostile options');
      },
      width: 64,
      height: 64,
    };
    expect(() => handleGenerationRequest(message)).not.toThrow();
    const r = call(message);
    expect(r.ok).toBe(false);
    expect(typeof r.error).toBe('string');
    expect('terrain' in r).toBe(false);
  });

  it('returns a failure without throwing when the width getter throws', () => {
    const message = {
      id: 3,
      options: { seed: 1 },
      get width(): number {
        throw new Error('hostile width');
      },
      height: 64,
    };
    expect(() => handleGenerationRequest(message)).not.toThrow();
    const r = call(message);
    expect(r.ok).toBe(false);
    expect(typeof r.error).toBe('string');
  });

  it('returns a failure without throwing for a proxy whose every trap throws', () => {
    const trap = (): never => {
      throw new Error('hostile proxy');
    };
    const proxy = new Proxy(
      {},
      {
        get: trap,
        has: trap,
        ownKeys: trap,
        getOwnPropertyDescriptor: trap,
        getPrototypeOf: trap,
      },
    );
    expect(() => handleGenerationRequest(proxy)).not.toThrow();
    const r = call(proxy);
    expect(r.ok).toBe(false);
    expect(typeof r.error).toBe('string');
  });
});

describe('handleGenerationRequest purity', () => {
  it('does not change the request message it receives', () => {
    const message = request({ options: { seed: 2, decorate: false } });
    const snapshot = JSON.stringify(message);
    call(message, () => stubLandmass());
    expect(JSON.stringify(message)).toBe(snapshot);
  });

  it('accepts GenerationOptions typed values through the same path', () => {
    const options: GenerationOptions = { seed: 2, style: 'pangaea', landAmount: 0.5, decorate: false };
    const generator = vi.fn<LandmassGenerator>(() => stubLandmass());
    const r = call(request({ options }), generator);
    expect(r.ok).toBe(true);
    expect(generator.mock.calls[0][0]).toEqual(options);
  });
});
