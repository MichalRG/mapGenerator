/// <reference types="node" />
import { createHash } from 'node:crypto';
import { TestBed } from '@angular/core/testing';
import { TerrainCode } from '../map/catalog';
import { validateGenerationOptions } from '../map/generation-options';
import { generateLandmass } from '../map/landmass';
import { CELL_SIZE, createMapProject } from '../map/map-project';
import { buildRiverEstuaryBand } from '../map/path-geometry';
import { MAX_PATHS, MAX_PATH_WIDTH } from '../map/paths';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { findRiverShorelineCrossing } from '../map/river-mouth';
import { buildWorldRivers, type WorldRiverGrid } from '../map/world-rivers';
import { EditorStore } from './editor-store';
import {
  createWorkerGenerationClient,
  type GenerationWorker,
} from './generation-client';
import {
  handleGenerationRequest,
  type GenerationResult,
} from './generation-protocol';
import { checkGenerationResult } from './generation-result';

function accepted(input: unknown) {
  const result = validateGenerationOptions(input);
  if (!result.ok) throw new Error(result.reason);
  return result.options;
}
function hash(value: Uint8Array | string): string {
  return createHash('sha256').update(value).digest('hex');
}

describe('GN3b ordinary river generation contract', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('GN3b real rivers preserve worker editing validation compatibility and sea and lake estuaries', async () => {
    const size = { width: 513, height: 385 };
    const base = {
      seed: 42,
      style: 'continents',
      landAmount: 0.4,
      decorate: true,
    };
    const options = accepted({ ...base, generator: 'world' });
    expect(accepted({ ...base, generator: 'world', rivers: 'some' })).toEqual(
      options,
    );
    expect(Object.hasOwn(options, 'rivers')).toBe(false);
    const riverOptions = accepted({ ...base, generator: 'world', settlements: 'none' });
    const direct = generateLandmass(riverOptions, size);
    expect(direct.paths?.length).toBeGreaterThan(0);
    if (!direct.paths) throw new Error('Missing real generated paths');
    expect(generateLandmass(riverOptions, size)).toEqual(direct);
    for (const change of [{ decorate: false }, { mountainStyle: 'blended' }]) {
      const alternative = generateLandmass(
        accepted({ ...base, generator: 'world', settlements: 'none', ...change }),
        size,
      );
      expect(alternative.paths).toEqual(direct.paths);
      expect(alternative.terrain).toEqual(direct.terrain);
      expect(alternative.biome).toEqual(direct.biome);
    }
    for (const symbol of direct.symbols) {
      const c = Math.floor(symbol.x / CELL_SIZE),
        r = Math.floor(symbol.y / CELL_SIZE);
      for (const path of direct.paths) {
        for (let i = 1; i < path.points.length; i++) {
          const a = path.points[i - 1],
            b = path.points[i];
          const steps = Math.max(
            1,
            Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (CELL_SIZE / 16)),
          );
          for (let s = 0; s <= steps; s++) {
            const x = a.x + ((b.x - a.x) * s) / steps,
              y = a.y + ((b.y - a.y) * s) / steps;
            expect(
              Math.floor(x / CELL_SIZE) === c &&
                Math.floor(y / CELL_SIZE) === r,
              'Decoration on a visible river cell',
            ).toBe(false);
          }
        }
      }
    }
    // Existing GN3 compatibility pins, independently exercised with the new tests.
    const classic = generateLandmass(accepted(base), size);
    expect(classic.paths ?? []).toEqual([]);
    expect(hash(classic.terrain)).toBe(
      '82933d026f4169e228946b49063ae1f51e99051c5251dfeefa5d553ef10e578d',
    );
    expect(hash(classic.biome)).toBe(
      '356cf1b933ba53b083e018ece583e237a85428053c62ea567e6cc851682daca9',
    );
    expect(hash(JSON.stringify(classic.symbols))).toBe(
      '7138db0d62733747f5647951883aeb86823605bb1969d27fbdaa1ea6f459865c',
    );
    expect(
      generateLandmass(accepted({ ...base, generator: 'classic' }), size),
    ).toEqual(classic);
    const none = generateLandmass(
      accepted({ ...base, generator: 'world', rivers: 'none', settlements: 'none' }),
      size,
    );
    expect(none.paths ?? []).toEqual([]);
    expect(hash(none.terrain)).toBe(
      '04c77b22a6234138398dd9cccb481c1bcde563f0c8e693c75f3692e565e530d4',
    );
    const repeatNone = generateLandmass(
      accepted({ ...base, generator: 'world', rivers: 'none', settlements: 'none' }),
      size,
    );
    expect(hash(none.biome)).toBe(hash(repeatNone.biome));
    expect(hash(JSON.stringify(none.symbols))).toBe(
      hash(JSON.stringify(repeatNone.symbols)),
    );

    const listeners = new Map<string, (event: unknown) => void>();
    let override: GenerationResult | undefined;
    const worker: GenerationWorker = {
      postMessage: (request) =>
        listeners.get('message')?.({
          data: override
            ? handleGenerationRequest(request, () => override!)
            : handleGenerationRequest(request),
        }),
      addEventListener: (type, listener) => {
        listeners.set(type, listener);
      },
      terminate: vi.fn(),
    };
    const client = createWorkerGenerationClient(() => worker);
    const store = TestBed.runInInjectionContext(() => new EditorStore());
    store.setGenerationClient(client);
    try {
      const transported = await client.generate({ options: riverOptions, ...size });
      expect(transported).toEqual(direct);
      expect(
        checkGenerationResult(transported, createMapProject(size))?.paths,
      ).toEqual(direct.paths);
      const project = createMapProject(size),
        before = serializeProject(project);
      store.loadProject(project);
      expect(await store.generateMapFromDialog(riverOptions, false)).toBe('applied');
      expect(store.project.paths).toEqual(direct.paths);
      const after = serializeProject(store.project);
      store.undo();
      expect(serializeProject(store.project)).toBe(before);
      expect(store.canUndo()).toBe(false);
      store.redo();
      expect(serializeProject(store.project)).toBe(after);
      const edited = store.project.paths[0];
      edited.points[0].x +=
        edited.points[0].x + 0.25 < size.width ? 0.25 : -0.25;
      const saved = serializeProject(store.project),
        opened = parseProjectFile(saved);
      expect(opened.ok).toBe(true);
      if (!opened.ok) throw new Error(opened.error);
      expect(opened.project.paths).toEqual(store.project.paths);
      expect(
        parseProjectFile(serializeProject(createMapProject(size))).ok,
      ).toBe(true);
      const first = direct.paths[0],
        dry = first.points[0];
      const invalid: unknown[] = [
        [{ ...first, kind: 'road' }],
        [{ ...first, geometry: 'smooth' }],
        [{ ...first, geometry: undefined }],
        [{ ...first, width: 0 }],
        [{ ...first, width: MAX_PATH_WIDTH + 1 }],
        [{ ...first, width: NaN }],
        [{ ...first, points: [{ x: Infinity, y: 0 }, dry] }],
        [{ ...first, points: [dry, { x: size.width + 1, y: dry.y }] }],
        [{ ...first, points: [dry, dry] }],
      ];
      for (const paths of invalid) {
        override = { ...direct, paths } as unknown as GenerationResult;
        const current = createMapProject(size);
        store.loadProject(current);
        const unchanged = serializeProject(current),
          revision = store.documentRevision();
        expect(checkGenerationResult(override, current)).toBeNull();
        expect(await store.generateMapFromDialog(options, false)).toBe(
          'failed',
        );
        expect(serializeProject(current)).toBe(unchanged);
        expect(store.documentRevision()).toBe(revision);
        expect(store.canUndo()).toBe(false);
        expect(store.generationMessage().length).toBeGreaterThan(0);
      }
      override = undefined;
      const full = createMapProject(size);
      full.paths = Array.from({ length: MAX_PATHS - 1 }, () => ({
        kind: 'road',
        width: 2,
        points: [
          { x: 2, y: 2 },
          { x: 10, y: 10 },
        ],
      }));
      store.loadProject(full);
      expect(await store.generateMapFromDialog(options, true)).toBe('applied');
      expect(store.project.paths.length).toBe(MAX_PATHS);
      expect(store.project.paths[MAX_PATHS - 1]).toEqual(direct.paths[0]);
      const endpoint =
        direct.paths[0].points[direct.paths[0].points.length - 1];
      const endCell =
        Math.floor(endpoint.y / CELL_SIZE) * direct.columns +
        Math.floor(endpoint.x / CELL_SIZE);
      expect(direct.terrain[endCell]).not.toBe(TerrainCode.Land);

      for (const receiving of [TerrainCode.Sea, TerrainCode.Water]) {
        const columns = 64,
          rows = 64,
          cells = columns * rows;
        const g: WorldRiverGrid = {
          columns,
          rows,
          width: columns * CELL_SIZE,
          height: rows * CELL_SIZE,
          cellSize: CELL_SIZE,
          terrain: new Uint8Array(cells).fill(TerrainCode.Land),
          elevation: new Uint16Array(cells),
          wetness: new Uint16Array(cells).fill(950),
          temperature: new Uint16Array(cells).fill(400),
        };
        for (let r = 0; r < rows; r++)
          for (let c = 0; c < columns; c++) {
            const cell = r * columns + c;
            g.elevation[cell] = 50000 - r * 400;
            if (r === rows - 1) {
              g.terrain[cell] = receiving;
              g.elevation[cell] = 0;
            }
          }
        const generated = buildWorldRivers(42, g, {
          rivers: 'some',
          arid: false,
        });
        expect(generated.paths.length).toBeGreaterThan(0);
        let mouths = 0;
        for (const path of generated.paths) {
          const end = path.points[path.points.length - 1];
          const cell =
            Math.floor(end.y / CELL_SIZE) * columns +
            Math.floor(end.x / CELL_SIZE);
          if (g.terrain[cell] === TerrainCode.Land) continue;
          mouths++;
          expect(g.terrain[cell]).toBe(receiving);
          expect(path.width).toBeGreaterThanOrEqual(2);
          const crossing = findRiverShorelineCrossing(g, path.points);
          expect(crossing?.receiving).toBe(receiving);
          expect(crossing?.point.y).toBeCloseTo((rows - 1) * CELL_SIZE, 8);
          const estuary = buildRiverEstuaryBand(path, g);
          expect(estuary?.receiving).toBe(receiving);
          expect(estuary?.water.length).toBeGreaterThan(0);
        }
        expect(mouths).toBeGreaterThan(0);
      }
    } finally {
      store.setGenerationClient(null);
      client.dispose();
    }
  }, 120000);
});
