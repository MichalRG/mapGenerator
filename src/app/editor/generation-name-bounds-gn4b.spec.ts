/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import * as ts from 'typescript';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { validateGenerationOptions } from '../map/generation-options';
import { LABEL_HALO_WIDTH_RATIO } from '../map/label-render';
import { labelCssFont, type PlacedLabel } from '../map/labels';
import { createMapProject } from '../map/map-project';
import { buildSettlementLabels } from '../map/world-settlement-names';
import { handleGenerationRequest } from './generation-protocol';

interface NameRun {
  text: string;
  size: number;
  bold: boolean;
}
interface NameBounds extends NameRun {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function load(entry: string): Record<string, unknown> | undefined {
  if (!existsSync(entry)) return undefined;
  const cache = new Map<string, { exports: Record<string, unknown> }>();
  function moduleAt(file: string): Record<string, unknown> {
    const cached = cache.get(file);
    if (cached) return cached.exports;
    const module = { exports: {} as Record<string, unknown> };
    cache.set(file, module);
    const code = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    }).outputText;
    runInNewContext(
      code,
      {
        module,
        exports: module.exports,
        document,
        window,
        HTMLCanvasElement,
        SVGElement,
        require: (name: string) => {
          if (!name.startsWith('.'))
            throw new Error(`Unexpected measurement dependency ${name}`);
          return moduleAt(resolve(dirname(file), name + '.ts'));
        },
      },
      { filename: file, timeout: 120000 },
    );
    return module.exports;
  }
  return moduleAt(entry);
}

function runs(seed: number): NameRun[] {
  const exported = load(resolve('src/app/map/world-settlement-name-runs.ts'));
  if (exported) {
    const candidate = exported['settlementNameRuns'];
    expect(typeof candidate).toBe('function');
    return (candidate as (seed: number) => NameRun[])(seed);
  }
  // Base has no measurement-table validator; exercise its existing naming API until the seam exists.
  return (['capital', 'medium', 'small'] as const).flatMap((tier) =>
    buildSettlementLabels(seed, [{ x: 258, y: 258, coastal: false, tier }], {
      width: 512,
      height: 512,
    }),
  );
}

function placed(run: NameRun): PlacedLabel {
  return {
    ...run,
    x: 0,
    y: 0,
    font: 'serif',
    italic: false,
    color: 'ink',
    halo: true,
    letterSpacing: 0,
  };
}

describe('GN4b renderer name measurements', () => {
  afterEach(() => vi.restoreAllMocks());

  it('GN4b name measurements validate full tables union renderer ink with halos and clean up on unavailable or invalid metrics', async () => {
    const seed = 42;
    const nameRuns = runs(seed);
    expect(nameRuns.length).toBeGreaterThan(0);
    const table = nameRuns.map((run) => ({
      ...run,
      left: -90,
      top: -14,
      right: 90,
      bottom: 14,
    }));
    const validated = validateGenerationOptions({
      seed,
      generator: 'world',
      style: 'pangaea',
      landAmount: 0.7,
      decorate: false,
      rivers: 'none',
      roads: 'none',
      settlements: 'some',
      nameSettlements: false,
    });
    if (!validated.ok) throw new Error(validated.reason);
    const p = createMapProject({ width: 512, height: 512 });
    p.terrain.fill(TerrainCode.Land);
    p.biome.fill(BiomeCode.Grass);
    const generate = vi.fn(() => ({
      columns: p.columns,
      rows: p.rows,
      terrain: p.terrain,
      biome: p.biome,
      symbols: [],
    }));
    const request = {
      id: 7,
      options: validated.options,
      width: p.width,
      height: p.height,
      nameBounds: table,
    };
    expect(handleGenerationRequest(request, generate).ok).toBe(true);
    expect(generate).toHaveBeenCalledTimes(1);
    const mutations: ((bounds: NameBounds[]) => void)[] = [
      (b) => {
        b[0].left = NaN;
      },
      (b) => {
        b[b.length - 1].bottom = Infinity;
      },
      (b) => {
        b[0].left = b[0].right + 1;
      },
      (b) => {
        b[b.length - 1].top = b[b.length - 1].bottom + 1;
      },
      (b) => {
        b.pop();
      },
    ];
    for (const mutate of mutations) {
      const forged = table.map((bound) => ({ ...bound }));
      mutate(forged);
      generate.mockClear();
      const response = handleGenerationRequest(
        { ...request, nameBounds: forged },
        generate,
      );
      expect(
        response.ok,
        'invalid ink bounds are rejected even when naming is off',
      ).toBe(false);
      if (!response.ok) expect(response.error.length).toBeGreaterThan(0);
      expect(generate).not.toHaveBeenCalled();
    }

    let unavailable = false;
    let invalidCanvas = false;
    let invalidSvg = false;
    let throwSvg = false;
    const measured: {
      text: string;
      font: string;
      align: string;
      baseline: string;
    }[] = [];
    const context = {
      font: '',
      textAlign: '',
      textBaseline: '',
      letterSpacing: '',
      measureText: (text: string) => {
        measured.push({
          text,
          font: context.font,
          align: context.textAlign,
          baseline: context.textBaseline,
        });
        return {
          width: 160,
          actualBoundingBoxLeft: invalidCanvas ? NaN : 70,
          actualBoundingBoxRight: 80,
          actualBoundingBoxAscent: 10,
          actualBoundingBoxDescent: 6,
          alphabeticBaseline: 0,
        };
      },
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      (() =>
        unavailable
          ? null
          : context) as typeof HTMLCanvasElement.prototype.getContext,
    );
    const originalCreate = document.createElementNS.bind(document);
    const boxes: { element: SVGElement; text: string }[] = [];
    vi.spyOn(document, 'createElementNS').mockImplementation(((
      namespace: string | null,
      qualifiedName: string,
    ) => {
      const element = originalCreate(namespace, qualifiedName);
      if (namespace === 'http://www.w3.org/2000/svg') {
        Object.defineProperty(element, 'getBBox', {
          value: () => {
            expect(
              element.isConnected,
              'SVG ink is measured while mounted',
            ).toBe(true);
            if (throwSvg) throw new Error('SVG measurement unavailable');
            boxes.push({
              element: element as SVGElement,
              text: element.textContent ?? '',
            });
            return {
              x: Number(element.getAttribute('x') ?? 0) - 100,
              y: Number(element.getAttribute('y') ?? 0) - 8,
              width: invalidSvg ? NaN : 140,
              height: 20,
            };
          },
        });
      }
      return element;
    }) as typeof document.createElementNS);
    const children = [...document.body.childNodes];
    const exported = load(resolve('src/app/editor/generation-name-bounds.ts'));
    const candidate = exported?.['measureGenerationNameBounds'];
    expect(typeof candidate, 'World names must use renderer measurements').toBe(
      'function',
    );
    const measure = candidate as (
      seed: number,
    ) => NameBounds[] | Promise<NameBounds[]>;
    const result = await measure(seed);
    expect(result).toHaveLength(nameRuns.length);
    for (const run of nameRuns) {
      const bound = result.find(
        (b) =>
          b.text === run.text && b.size === run.size && b.bold === run.bold,
      );
      expect(
        bound,
        'every seeded run and tier style has ink bounds',
      ).toBeDefined();
      const halo = Math.max(1, run.size * LABEL_HALO_WIDTH_RATIO) / 2;
      expect(bound!.left).toBeCloseTo(-100 - halo);
      expect(bound!.right).toBeCloseTo(80 + halo);
      expect(bound!.top).toBeCloseTo(-10 - halo);
      expect(bound!.bottom).toBeCloseTo(12 + halo);
      expect(
        measured.some(
          (m) =>
            m.text === run.text &&
            m.font === labelCssFont(placed(run)) &&
            m.align === 'center' &&
            m.baseline === 'middle',
        ),
        'Canvas measurement uses the rendered font and anchor',
      ).toBe(true);
      expect(boxes.some((b) => b.text.includes(run.text))).toBe(true);
    }
    expect([...document.body.childNodes]).toEqual(children);
    expect(boxes.every((b) => !b.element.isConnected)).toBe(true);
    for (const failure of [
      'canvas unavailable',
      'canvas invalid',
      'svg invalid',
      'svg throws',
    ]) {
      unavailable = failure === 'canvas unavailable';
      invalidCanvas = failure === 'canvas invalid';
      invalidSvg = failure === 'svg invalid';
      throwSvg = failure === 'svg throws';
      const fresh = load(resolve('src/app/editor/generation-name-bounds.ts'))!;
      const measureAgain = fresh[
        'measureGenerationNameBounds'
      ] as typeof measure;
      await expect(
        Promise.resolve().then(() => measureAgain(seed)),
      ).rejects.toThrow();
      expect(
        [...document.body.childNodes],
        'temporary SVG removed on failure',
      ).toEqual(children);
      expect(boxes.every((b) => !b.element.isConnected)).toBe(true);
    }
  }, 120000);
});
