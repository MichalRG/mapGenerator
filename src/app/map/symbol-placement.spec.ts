/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import ts from 'typescript';
import * as categories from './symbol-categories';
import * as symbols from './symbols';
import type { PlacedSymbol } from './symbols';

type OrientedSymbol = PlacedSymbol & { rotation?: number; mirror?: boolean };
type Randomise = (
  base: PlacedSymbol,
  options: { size: boolean; rotation: boolean; mirror: boolean; variant: boolean },
  next: () => number,
) => OrientedSymbol;
const transforms = { size: true, rotation: true, mirror: true, variant: false };

// Angular cannot mock relative modules. Load the planned pure API without a missing import
// masking assertion-level RED, and supply its public dependencies from the normal test bundle.
function placement(): Randomise {
  const filename = resolve('src/app/map/symbol-placement.ts');
  expect(existsSync(filename), 'R1 provides the planned randomisePlacedSymbol public API').toBe(
    true,
  );
  const cache = new Map<string, { exports: Record<string, unknown> }>();
  const load = (file: string): Record<string, unknown> => {
    const cached = cache.get(file);
    if (cached) return cached.exports;
    const module = { exports: {} };
    cache.set(file, module);
    const require = (id: string): unknown => {
      if (id === './symbols') return symbols;
      if (id === './symbol-categories') return categories;
      if (id.startsWith('.'))
        return load(resolve(dirname(file), id + (id.endsWith('.ts') ? '' : '.ts')));
      return createRequire(file)(id);
    };
    const output = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      fileName: file,
    });
    new Function('require', 'module', 'exports', output.outputText)(
      require,
      module,
      module.exports,
    );
    return module.exports;
  };
  const fn = load(filename)['randomisePlacedSymbol'];
  expect(typeof fn).toBe('function');
  return fn as Randomise;
}

describe('R1 placement sampling contract', () => {
  it('R1 controlled samples multiply scale without UI snapping and preserve the centre', () => {
    const randomise = placement();
    const base: PlacedSymbol = { kind: 'conifer', x: 12.5, y: 28.75, scale: 1.35 };
    for (const draw of [0, 0.123456, 0.5, 1 - Number.EPSILON]) {
      const result = randomise(base, transforms, () => draw);
      expect(result.x).toBe(base.x);
      expect(result.y).toBe(base.y);
      expect(result.kind).toBe(base.kind);
      expect(result.scale).toBeCloseTo(base.scale * (0.85 + draw * 0.3), 12);
      expect(result.rotation ?? 0).toBeCloseTo(-8 + draw * 16, 12);
    }
    expect(base).toEqual({ kind: 'conifer', x: 12.5, y: 28.75, scale: 1.35 });
    expect(
      randomise(base, transforms, () => 0.123456).scale % symbols.SYMBOL_SCALE_STEP,
    ).not.toBeCloseTo(0, 6);
  });

  it('R1 controlled extremes clamp both scale limits and omit generated identity transforms', () => {
    const randomise = placement();
    const base: PlacedSymbol = { kind: 'ship', x: 10, y: 20, scale: 1 };
    expect(randomise({ ...base, scale: symbols.MIN_SYMBOL_SCALE }, transforms, () => 0).scale).toBe(
      symbols.MIN_SYMBOL_SCALE,
    );
    expect(
      randomise({ ...base, scale: symbols.MAX_SYMBOL_SCALE }, transforms, () => 1 - Number.EPSILON)
        .scale,
    ).toBe(symbols.MAX_SYMBOL_SCALE);
    const mirrorOutcomes = [0, 1 - Number.EPSILON].map((draw) =>
      randomise(base, transforms, () => draw),
    );
    expect(mirrorOutcomes.map((result) => result.mirror === true).sort()).toEqual([false, true]);
    const identity = randomise(base, transforms, () => 0.5);
    expect(Object.hasOwn(identity, 'rotation')).toBe(false);
    for (const result of [...mirrorOutcomes, identity]) {
      if (result.mirror !== true) expect(Object.hasOwn(result, 'mirror')).toBe(false);
    }
  });
});
