/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import ts from 'typescript';
import * as categories from './symbol-categories';
import * as symbols from './symbols';
import type { PlacedSymbol } from './symbols';

interface Options {
  size: boolean;
  rotation: boolean;
  mirror: boolean;
  variant: boolean;
}
const off: Options = {
  size: false,
  rotation: false,
  mirror: false,
  variant: false,
};
type Sampler = (
  base: PlacedSymbol,
  options: Readonly<Options>,
  next: () => number,
) => PlacedSymbol;

function sampler(): Sampler {
  const cache = new Map<string, { exports: Record<string, unknown> }>();
  const load = (file: string): Record<string, unknown> => {
    const known = cache.get(file);
    if (known) return known.exports;
    const module = { exports: {} };
    cache.set(file, module);
    const require = (id: string): unknown => {
      if (id === './symbols') return symbols;
      if (id === './symbol-categories') return categories;
      return id.startsWith('.')
        ? load(resolve(dirname(file), id + (id.endsWith('.ts') ? '' : '.ts')))
        : createRequire(file)(id);
    };
    const compiled = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
      fileName: file,
    });
    expect(compiled.diagnostics ?? []).toEqual([]);
    new Function('require', 'module', 'exports', compiled.outputText)(
      require,
      module,
      module.exports,
    );
    return module.exports;
  };
  return load(resolve('src/app/map/symbol-placement.ts'))[
    'randomisePlacedSymbol'
  ] as Sampler;
}

describe('R2 independent controlled sampling', () => {
  it('R2 size alone preserves artwork and transforms while sampling precise clamped scales', () => {
    const sample = sampler();
    for (const artwork of [
      { kind: 'conifer' as const },
      { kind: 'custom' as const, asset: 'arrow' },
    ]) {
      const base = { ...artwork, x: 12.5, y: 28.75, scale: 1.35 };
      for (const draw of [0, 0.123456, 0.5, 1 - Number.EPSILON]) {
        const next = vi.fn(() => draw);
        const result = sample(base, { ...off, size: true }, next);
        expect(result).toEqual({
          ...base,
          scale: base.scale * (0.85 + draw * 0.3),
        });
        expect(next).toHaveBeenCalledTimes(1);
      }
      const precise = sample(base, { ...off, size: true }, () => 0.123456);
      expect(precise.scale % symbols.SYMBOL_SCALE_STEP).not.toBeCloseTo(0, 6);
      expect(
        sample(
          { ...base, scale: symbols.MIN_SYMBOL_SCALE },
          { ...off, size: true },
          () => 0,
        ).scale,
      ).toBe(symbols.MIN_SYMBOL_SCALE);
      expect(
        sample(
          { ...base, scale: symbols.MAX_SYMBOL_SCALE },
          { ...off, size: true },
          () => 1 - Number.EPSILON,
        ).scale,
      ).toBe(symbols.MAX_SYMBOL_SCALE);
      expect(base).toEqual({ ...artwork, x: 12.5, y: 28.75, scale: 1.35 });
    }
  });

  it('R2 rotation alone preserves size and artwork and omits the zero angle', () => {
    const sample = sampler();
    const base: PlacedSymbol = {
      kind: 'dead-tree',
      x: 12.5,
      y: 28.75,
      scale: 1.35,
    };
    for (const draw of [0, 0.25, 0.5, 0.75, 1 - Number.EPSILON]) {
      const next = vi.fn(() => draw);
      const angle = -8 + draw * 16;
      expect(sample(base, { ...off, rotation: true }, next)).toEqual({
        ...base,
        ...(angle === 0 ? {} : { rotation: angle }),
      });
      expect(next).toHaveBeenCalledTimes(1);
    }
    expect(base).toEqual({ kind: 'dead-tree', x: 12.5, y: 28.75, scale: 1.35 });
  });

  it('R2 mirror threshold and active draw order leave disabled effects untouched', () => {
    const sample = sampler();
    const base: PlacedSymbol = {
      kind: 'conifer',
      x: 12.5,
      y: 28.75,
      scale: 1.35,
    };
    for (const draw of [0, 0.5 - Number.EPSILON, 0.5, 1 - Number.EPSILON]) {
      const next = vi.fn(() => draw);
      expect(sample(base, { ...off, mirror: true }, next)).toEqual({
        ...base,
        ...(draw < 0.5 ? { mirror: true } : {}),
      });
      expect(next).toHaveBeenCalledTimes(1);
    }
    const none = vi.fn(() => 0.25);
    expect(sample(base, off, none)).toEqual(base);
    expect(none).not.toHaveBeenCalled();
    const treeKinds = categories.SYMBOL_CATEGORIES.find(
      (entry) => entry.id === 'trees',
    )!.kinds;
    for (let mask = 1; mask < 16; mask++) {
      const options: Options = {
        size: !!(mask & 1),
        rotation: !!(mask & 2),
        mirror: !!(mask & 4),
        variant: !!(mask & 8),
      };
      for (const custom of [false, true]) {
        const artwork: PlacedSymbol = custom
          ? { ...base, kind: 'custom', asset: 'arrow' }
          : base;
        const draws = [0.125, 0.75, 0.25, 0.9];
        let consumed = 0;
        const next = vi.fn(() => {
          expect(consumed).toBeLessThan(draws.length);
          return draws[consumed++];
        });
        let index = 0;
        const expected = { ...artwork };
        if (options.size) expected.scale *= 0.85 + draws[index++] * 0.3;
        if (options.rotation) expected.rotation = -8 + draws[index++] * 16;
        if (options.mirror && draws[index++] < 0.5) expected.mirror = true;
        if (options.variant && !custom)
          expected.kind =
            treeKinds[Math.floor(draws[index++] * treeKinds.length)];
        expect(sample(artwork, options, next)).toEqual(expected);
        expect(next).toHaveBeenCalledTimes(index);
      }
    }
    for (const draw of [0, 1 - Number.EPSILON]) {
      const next = vi.fn(() => draw);
      const ship = { ...base, kind: 'ship' as const };
      expect(sample(ship, { ...off, variant: true }, next)).toEqual({
        ...ship,
        kind: draw === 0 ? 'ship' : 'iso-sailing-ship',
      });
      expect(next).toHaveBeenCalledTimes(1);
      const variant = sample(base, { ...off, variant: true }, () => draw);
      expect(variant).toEqual({
        ...base,
        kind: treeKinds[Math.floor(draw * treeKinds.length)],
      });
    }
  });
});
