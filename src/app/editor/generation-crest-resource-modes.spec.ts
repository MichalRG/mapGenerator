import { TerrainCode } from '../map/catalog';
import { generationIntent } from '../map/layer-locks';
import { createMapProject, CELL_SIZE } from '../map/map-project';
import { hitTestRegion } from '../map/region-geometry';
import type { PlacedRegion } from '../map/regions';
import { EditorStore } from './editor-store';
import { createWorkerGenerationClient, type GenerationClient, type GenerationClientRequest } from './generation-client';
import { handleGenerationRequest, type GenerationRequest, type GenerationResult } from './generation-protocol';
import { checkGenerationResult, generationResultMatchesRequest } from './generation-result';

/**
 * Crest modes and resource placement through the store, the worker protocol and the result check
 * (spec-mapgen-generator-crest-resource-modes): region anchors of the kept regions, the landmass fallback.
 */

const SIZE = { width: 1024, height: 768 };
const WORLD = { seed: 4242, style: 'continents', landAmount: 0.4, decorate: true, generator: 'world' } as const;

const region = (points: { x: number; y: number }[]): PlacedRegion =>
  ({ kind: 'kingdom', color: 'berry', borderStyle: 'solid', points }) as PlacedRegion;
const REGIONS = [
  region([{ x: 60, y: 60 }, { x: 420, y: 60 }, { x: 420, y: 360 }, { x: 60, y: 360 }]),
  region([{ x: 520, y: 80 }, { x: 960, y: 120 }, { x: 900, y: 380 }, { x: 560, y: 340 }]),
  region([{ x: 200, y: 440 }, { x: 800, y: 440 }, { x: 700, y: 720 }, { x: 260, y: 720 }]),
];

function generated(request: GenerationClientRequest): GenerationResult {
  const response = handleGenerationRequest({ id: 1, ...request });
  if (!response.ok) throw new Error(response.error);
  const { id: _id, ok: _ok, ...result } = response;
  return result;
}

describe('crest modes through the store', () => {
  let store: EditorStore;
  let requests: GenerationClientRequest[];

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject(SIZE));
    (store.project.regions as PlacedRegion[]).push(...REGIONS.map((r) => ({ ...r, points: r.points.map((p) => ({ ...p })) })));
    requests = [];
    const client: GenerationClient = {
      generate: (request) => {
        requests.push(request);
        return Promise.resolve(generated(request));
      },
      dispose: () => undefined,
    };
    store.setGenerationClient(client);
  });

  const crestsOf = () => store.project.symbols.filter((s) => s.kind.startsWith('crest-'));

  it('places one different crest inside each kept region (Keep existing on)', async () => {
    expect(await store.generateMapFromDialog({ ...WORLD, crests: 'regions' }, true)).toBe('applied');
    expect(requests[0].regionAnchors?.length).toBe(3);
    const crests = crestsOf();
    expect(crests.length).toBe(3);
    expect(new Set(crests.map((c) => c.kind)).size).toBe(3);
    crests.forEach((crest, i) => expect(hitTestRegion(store.project.regions, crest, 1)).toBe(i));
    expect(store.project.settings.generation?.options.crests).toBe('regions');
  });

  it('anchors the crests on the regions for a programmatic generation too, and never for cities', async () => {
    expect(await store.generateMap({ ...WORLD, decorate: false, crests: 'regions' })).toBe('applied');
    expect(requests[0].regionAnchors?.length).toBe(3);
    expect(await store.generateMapFromDialog({ ...WORLD, crests: 'cities' }, true)).toBe('applied');
    expect(Object.hasOwn(requests[1], 'regionAnchors')).toBe(false);
  });

  it('falls back to the landmasses when Keep existing is off (the regions are removed)', async () => {
    expect(await store.generateMapFromDialog({ ...WORLD, crests: 'regions' }, false)).toBe('applied');
    expect(Object.hasOwn(requests[0], 'regionAnchors')).toBe(false);
    expect(store.project.regions.length).toBe(0);
    const crests = crestsOf();
    expect(crests.length).toBeGreaterThan(0);
    expect(crests.length).toBeLessThanOrEqual(10);
    for (const crest of crests) {
      const cell = Math.floor(crest.y / CELL_SIZE) * store.project.columns + Math.floor(crest.x / CELL_SIZE);
      expect(store.project.terrain[cell]).toBe(TerrainCode.Land);
    }
  });

  it('sends no region anchors for a resized Generate, even with Keep existing on', async () => {
    expect(await store.generateMapFromDialog({ ...WORLD, crests: 'regions' }, true, { width: 800, height: 600 })).toBe('applied');
    expect(Object.hasOwn(requests[0], 'regionAnchors')).toBe(false);
    expect(store.project.width).toBe(800);
  });

  it('sends no region anchors with Keep existing on but no regions, and crowns the landmasses', async () => {
    (store.project.regions as PlacedRegion[]).length = 0;
    expect(await store.generateMapFromDialog({ ...WORLD, crests: 'regions' }, true)).toBe('applied');
    expect(Object.hasOwn(requests[0], 'regionAnchors')).toBe(false);
    const crests = crestsOf();
    expect(crests.length).toBeGreaterThanOrEqual(1);
    for (const crest of crests) {
      const cell = Math.floor(crest.y / CELL_SIZE) * store.project.columns + Math.floor(crest.x / CELL_SIZE);
      expect(store.project.terrain[cell]).toBe(TerrainCode.Land);
    }
  });

  it('places region crests with the Classic generator and resources near settlements only with settlements', async () => {
    expect(await store.generateMapFromDialog({ seed: 9, style: 'islands', landAmount: 0.4, decorate: true, crests: 'regions', resources: 'many', resourcePlacement: 'settlements' }, true))
      .toBe('applied');
    expect(crestsOf().length).toBe(3);
    expect(store.project.symbols.some((s) => s.kind.startsWith('resource-'))).toBe(false);
    expect(store.generationMessage()).toBe('');
  });

  it('restores the modes from options and maps legacy crests true to cities', () => {
    expect(store.applyGenerationOptions({ ...WORLD, crests: 'regions', resources: 'few', resourcePlacement: 'settlements' })).toBe(true);
    expect(store.generationCrests()).toBe('regions');
    expect(store.generationResourcePlacement()).toBe('settlements');
    expect(store.applyGenerationOptions({ ...WORLD, crests: true, resources: 'few' })).toBe(true);
    expect(store.generationCrests()).toBe('cities');
    expect(store.generationResourcePlacement()).toBe('map');
    store.setGenerationCrests(false);
    expect(store.generationCrests()).toBe('off');
    store.setGenerationCrests('towns');
    expect(store.generationCrests()).toBe('off');
  });
});

describe('crest modes: protocol, result check and locks', () => {
  it('forwards region anchors from the client to the worker only when present', () => {
    const posted: GenerationRequest[] = [];
    const client = createWorkerGenerationClient(() => ({
      postMessage: (message) => posted.push(message),
      addEventListener: () => undefined,
      terminate: () => undefined,
    }));
    const options = { seed: 1, style: 'islands', landAmount: 0.4, decorate: false } as const;
    void client.generate({ options, width: 4, height: 4, regionAnchors: [{ x: 1, y: 2, r: 3 }] }).catch(() => undefined);
    void client.generate({ options, width: 4, height: 4 }).catch(() => undefined);
    expect(posted[0].regionAnchors).toEqual([{ x: 1, y: 2, r: 3 }]);
    expect(Object.hasOwn(posted[1], 'regionAnchors')).toBe(false);
    client.dispose();
  });

  it('passes valid region anchors to the generator and rejects invalid ones', () => {
    const generate = vi.fn(() => ({ columns: 1, rows: 1, terrain: new Uint8Array(1), biome: new Uint8Array(1), symbols: [] }));
    const anchors = [{ x: 10, y: 20, r: 5 }];
    expect(handleGenerationRequest({ id: 1, options: { seed: 1, crests: 'regions' }, width: 4, height: 4, regionAnchors: anchors }, generate).ok).toBe(true);
    expect(generate.mock.calls[0]).toEqual([{ seed: 1, style: 'continents', landAmount: 0.4, decorate: true, crests: 'regions' }, { width: 4, height: 4 }, undefined, anchors]);
    for (const bad of [[{ x: 1, y: 1 }], 'centre', [{ x: 1, y: Infinity, r: 1 }], [{ x: 1, y: 1, r: -1 }]]) {
      expect(handleGenerationRequest({ id: 2, options: { seed: 1 }, width: 4, height: 4, regionAnchors: bad }, generate))
        .toEqual({ id: 2, ok: false, error: 'invalid request: regionAnchors must be a list of at most 500 points with a radius' });
    }
    expect(handleGenerationRequest({ id: 3, options: { seed: 1, crests: 'towns' }, width: 4, height: 4 }, generate))
      .toEqual({ id: 3, ok: false, error: expect.stringContaining('invalid options: crests must be cities or regions') });
  });

  it('accepts region crests without settlements but not city crests, and resources near settlements only with settlements', () => {
    const project = createMapProject(SIZE);
    const classic = { seed: 9, style: 'archipelago', landAmount: 0.4, decorate: true } as const;
    const checked = checkGenerationResult(generated({ options: { ...classic, crests: 'regions' }, ...SIZE }), project)!;
    expect(checked.crests?.length).toBeGreaterThan(0);
    expect(generationResultMatchesRequest(checked, { ...classic, crests: 'regions' })).toBe(true);
    expect(generationResultMatchesRequest(checked, { ...classic, crests: 'cities' })).toBe(false);
    expect(generationResultMatchesRequest(checked, classic)).toBe(false);
    const world = checkGenerationResult(generated({ options: { ...WORLD, resources: 'some', resourcePlacement: 'settlements' }, ...SIZE }), project)!;
    expect(world.resources?.length).toBeGreaterThan(0);
    expect(generationResultMatchesRequest(world, { ...WORLD, resources: 'some', resourcePlacement: 'settlements' })).toBe(true);
    expect(generationResultMatchesRequest(world, { ...WORLD, settlements: 'none', resources: 'some', resourcePlacement: 'settlements' })).toBe(false);
  });

  it('counts region crests as adding crests for every generator, resources near settlements only with settlements', () => {
    const classic = { seed: 9, style: 'islands', landAmount: 0.4, decorate: true } as const;
    expect(generationIntent({ ...classic, crests: 'regions' }, false).crests).toBe(true);
    expect(generationIntent({ ...classic, crests: 'cities' }, false).crests).toBeUndefined();
    expect(generationIntent({ ...WORLD, crests: true }, false).crests).toBe(true);
    expect(generationIntent({ ...classic, resources: 'some', resourcePlacement: 'settlements' }, false).resources).toBeUndefined();
    expect(generationIntent({ ...WORLD, resources: 'some', resourcePlacement: 'settlements' }, false).resources).toBe(true);
  });
});
