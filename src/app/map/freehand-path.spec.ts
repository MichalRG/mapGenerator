/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import ts from 'typescript';
import type { Point } from './coordinates';
import { MAX_PATH_POINTS, type PathKind } from './paths';

interface Samples {
  append(point: Point): void;
  previewPoints(): Point[];
  finish(kind: PathKind, wobble?: 'off' | 'low' | 'high', seed?: number): Point[];
}

// Like the R1 pure-helper spec, load locally so a missing module is an assertion, not a bundle error.
function samples(start: Point, scale = 1): Samples {
  const filename = resolve('src/app/map/freehand-path.ts');
  expect(existsSync(filename), 'W1 supplies the planned FreehandPathSamples API').toBe(true);
  const cache = new Map<string, { exports: Record<string, unknown> }>();
  const load = (file: string): Record<string, unknown> => {
    const cached = cache.get(file);
    if (cached) return cached.exports;
    const module = { exports: {} };
    cache.set(file, module);
    const require = (id: string): unknown => id.startsWith('.')
      ? load(resolve(dirname(file), id + (id.endsWith('.ts') ? '' : '.ts')))
      : createRequire(file)(id);
    const output = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      fileName: file,
    });
    new Function('require', 'module', 'exports', output.outputText)(require, module, module.exports);
    return module.exports;
  };
  const Constructor = load(filename)['FreehandPathSamples'];
  expect(typeof Constructor).toBe('function');
  return new (Constructor as new (start: Point, scale: number) => Samples)(start, scale);
}

describe('W1 freehand sampling acceptance', () => {
  it('W1 simplifies past compaction without losing bends endpoints or draw order', () => {
    const y = (x: number): number => x <= 1000 ? 100 + x / 5
      : x <= 3000 ? 300 - (x - 1000) / 10
      : 100 + (x - 3000) / 5;
    const start = { x: 0, y: y(0) };
    const trace = samples(start);
    for (let x = 1; x <= 6000; x++) {
      trace.append({ x, y: y(x) });
      if (x % 1000 === 0) {
        const preview = trace.previewPoints();
        expect(preview.length).toBeLessThanOrEqual(MAX_PATH_POINTS);
        expect(preview[0]).toEqual(start);
        expect(preview.at(-1)).toEqual({ x, y: y(x) });
      }
    }
    const result = trace.finish('road');
    expect(result[0]).toEqual(start);
    expect(result.at(-1)).toEqual({ x: 6000, y: y(6000) });
    expect(result.length).toBeLessThan(20);
    for (const x of [1000, 3000])
      expect(result.some((p) => Math.hypot(p.x - x, p.y - y(x)) <= 2)).toBe(true);
    expect(result.every((p, i) => i === 0 || p.x > result[i - 1].x)).toBe(true);
    const complex = samples(start);
    for (let x = 1; x <= 6000; x++) complex.append({ x, y: 200 + (x % 2) * 100 });
    const capped = complex.finish('road');
    expect(capped.length).toBeGreaterThanOrEqual(2);
    expect(capped.length).toBeLessThanOrEqual(MAX_PATH_POINTS);
    expect(capped[0]).toEqual(start);
    expect(capped.at(-1)).toEqual({ x: 6000, y: 200 });
    expect(capped.every((p, i) => i === 0 || p.x > capped[i - 1].x)).toBe(true);
  });

  it('W1 simplification tolerance is screen based and keeps a returning stroke', () => {
    for (const scale of [0.5, 1, 4]) {
      const trace = samples({ x: 10, y: 10 }, scale);
      trace.append({ x: 30 / scale + 10, y: 10 });
      trace.append({ x: 60 / scale + 10, y: 18 / scale + 10 });
      trace.append({ x: 90 / scale + 10, y: 10 });
      const result = trace.finish('road');
      expect(result).toContainEqual({ x: 60 / scale + 10, y: 18 / scale + 10 });
      expect(result.length).toBeLessThanOrEqual(MAX_PATH_POINTS);
    }
    const empty = samples({ x: 10, y: 10 });
    empty.append({ x: 10, y: 10 });
    expect(empty.finish('road')).toEqual([]);
    const loop = samples({ x: 10, y: 10 });
    loop.append({ x: 60, y: 80 });
    loop.append({ x: 10, y: 10 });
    const result = loop.finish('road');
    expect(result[0]).toEqual({ x: 10, y: 10 });
    expect(result.at(-1)).toEqual(result[0]);
    expect(result).toContainEqual({ x: 60, y: 80 });
  });

  it('W1 seeded wobble varies straight strokes reproducibly with stronger High and fixed endpoints', () => {
    for (const scale of [0.5, 1, 4]) {
      const start = { x: 100, y: 100 };
      const end = { x: 100 + 240 / scale, y: 100 };
      const draw = (mode: 'off' | 'low' | 'high'): Point[] => {
        const trace = samples(start, scale);
        trace.append(end);
        return trace.finish('road', mode, 918273);
      };
      const off = draw('off'), low = draw('low'), high = draw('high');
      expect(off.every((p) => p.y === start.y)).toBe(true);
      for (const [mode, points, limit] of [
        ['low', low, 1.5], ['high', high, 3],
      ] as const) {
        expect(points).toEqual(draw(mode));
        expect(points[0]).toEqual(start);
        expect(points.at(-1)).toEqual(end);
        expect(points.length).toBeGreaterThan(2);
        expect(points.length).toBeLessThanOrEqual(MAX_PATH_POINTS);
        const offset = Math.max(...points.map((p) => Math.abs(p.y - start.y) * scale));
        expect(offset).toBeGreaterThan(0);
        expect(offset).toBeLessThanOrEqual(limit + 1e-9);
        expect(points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
      }
      expect(Math.max(...high.map((p) => Math.abs(p.y - 100))))
        .toBeGreaterThan(Math.max(...low.map((p) => Math.abs(p.y - 100))));
    }
  });
});
