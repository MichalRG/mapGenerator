import { TestBed } from '@angular/core/testing';
import { EditorStore } from '../editor/editor-store';
import { handleGenerationRequest } from '../editor/generation-protocol';
import { validateGenerationOptions } from './generation-options';
import { createMapProject } from './map-project';
import { serializeProject } from './project-file';

const base = {
  seed: 42,
  style: 'continents',
  landAmount: 0.4,
  decorate: false,
};
const world = { ...base, generator: 'world' };

describe('GN4 request contract', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('GN4 World request alternatives validate while defaults are omitted and invalid or inherited additions cannot dispatch', async () => {
    const defaults = validateGenerationOptions(world);
    expect(defaults.ok).toBe(true);
    const explicit = validateGenerationOptions({
      ...world,
      settlements: 'some',
      settlementStyle: 'illustrated',
      roads: 'main',
      nameSettlements: true,
    });
    expect(
      explicit,
      'explicit defaults remain the pinned World request',
    ).toEqual(defaults);
    if (!explicit.ok) throw new Error(explicit.reason);
    for (const key of [
      'settlements',
      'settlementStyle',
      'roads',
      'nameSettlements',
    ])
      expect(Object.hasOwn(explicit.options, key)).toBe(false);
    for (const change of [
      { settlements: 'none' },
      { settlements: 'few' },
      { settlements: 'many' },
      { settlementStyle: 'markers' },
      { roads: 'none' },
      { roads: 'all' },
      { nameSettlements: false },
    ]) {
      const checked = validateGenerationOptions({ ...world, ...change });
      expect(checked.ok).toBe(true);
      if (!checked.ok) throw new Error(checked.reason);
      expect(checked.options).toMatchObject(change);
      expect(validateGenerationOptions(checked.options)).toEqual(checked);
    }
    expect(
      validateGenerationOptions(
        Object.assign(
          Object.create({
            settlements: 'none',
            settlementStyle: 'markers',
            roads: 'all',
            nameSettlements: false,
          }),
          world,
        ),
      ),
    ).toEqual(defaults);

    const store = TestBed.runInInjectionContext(() => new EditorStore());
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    const before = serializeProject(store.project),
      revision = store.documentRevision();
    const dispatch = vi.fn(async () => ({
      columns: store.project.columns,
      rows: store.project.rows,
      terrain: store.project.terrain.slice(),
      biome: store.project.biome.slice(),
      symbols: [],
    }));
    store.setGenerationClient({ generate: dispatch, dispose: () => undefined });
    try {
      const invalid: object[] = [{ ...world, settlement: 'few' }];
      for (const key of [
        'settlements',
        'settlementStyle',
        'roads',
        'nameSettlements',
      ]) {
        for (const value of [undefined, null, 1, '', 'INVALID', [], {}])
          invalid.push({ ...world, [key]: value });
        if (key !== 'nameSettlements') invalid.push({ ...world, [key]: true });
        else invalid.push({ ...world, [key]: 'false' });
        const value =
          key === 'nameSettlements'
            ? false
            : key === 'settlementStyle'
              ? 'markers'
              : key === 'roads'
                ? 'all'
                : 'few';
        invalid.push(
          { ...base, [key]: value },
          { ...base, generator: 'classic', [key]: value },
        );
        invalid.push(
          Object.defineProperty({ ...world }, key, { value: undefined }),
        );
      }
      for (const input of invalid) {
        const checked = validateGenerationOptions(input);
        expect(checked.ok, JSON.stringify(input)).toBe(false);
        if (checked.ok) throw new Error('Invalid GN4 request accepted');
        expect(checked.reason.trim().length).toBeGreaterThan(0);
        const generator = vi.fn(() => ({
          columns: store.project.columns,
          rows: store.project.rows,
          terrain: store.project.terrain.slice(),
          biome: store.project.biome.slice(),
          symbols: [],
        }));
        const response = handleGenerationRequest(
          { id: 1, options: input, width: 64, height: 48 },
          generator,
        );
        expect(response.ok).toBe(false);
        expect(generator).not.toHaveBeenCalled();
        expect(await store.generateMapFromDialog(input, true)).toBe('invalid');
        expect(store.generationMessage()).toContain(checked.reason);
        expect(dispatch).not.toHaveBeenCalled();
        expect(serializeProject(store.project)).toBe(before);
        expect(store.documentRevision()).toBe(revision);
        expect(store.canUndo()).toBe(false);
      }
    } finally {
      store.setGenerationClient(null);
    }
  });
});
