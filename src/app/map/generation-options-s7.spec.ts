import { TestBed } from '@angular/core/testing';
import {
  validateGenerationOptions,
  type GenerationOptions,
} from './generation-options';
import { generateLandmass } from './landmass';
import { createMapProject } from './map-project';
import { serializeProject } from './project-file';
import { EditorStore } from '../editor/editor-store';
import {
  handleGenerationRequest,
  type LandmassGenerator,
} from '../editor/generation-protocol';
import type { GenerationClient } from '../editor/generation-client';

const base: GenerationOptions = {
  seed: 42,
  style: 'continents',
  landAmount: 0.4,
  decorate: true,
};
const size = { width: 512, height: 512 };
function accepted(input: unknown) {
  const result = validateGenerationOptions(input);
  expect(result.ok, result.ok ? '' : result.reason).toBe(true);
  if (!result.ok) throw new Error(result.reason);
  return result.options;
}

describe('S7 generation boundary contract', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('S7 own Blended survives normalization editor and worker while Classic and inherited style retain the legacy shape', async () => {
    for (const input of [
      base,
      { ...base, mountainStyle: 'classic' },
      Object.assign(Object.create({ mountainStyle: 'blended' }), base),
      Object.assign(
        Object.create({ mountainStyle: 'invalid-inherited-style' }),
        base,
      ),
    ]) {
      const options = accepted(input);
      expect(options).toEqual(base);
      expect(Object.keys(options).sort()).toEqual([
        'decorate',
        'landAmount',
        'seed',
        'style',
      ]);
    }
    const blended = { ...base, mountainStyle: 'blended' as const };
    expect(accepted(accepted(blended))).toEqual(blended);
    expect(
      accepted(
        Object.defineProperty({ ...base }, 'mountainStyle', {
          value: 'blended',
        }),
      ),
    ).toEqual(blended);
    const store = TestBed.runInInjectionContext(() => new EditorStore());
    store.loadProject(createMapProject(size));
    const inputs: unknown[] = [];
    const client: GenerationClient = {
      generate: async (request) => {
        inputs.push(request.options);
        const response = handleGenerationRequest({ ...request, id: 7 });
        expect(response.ok).toBe(true);
        if (!response.ok) throw new Error(response.error);
        return response;
      },
      dispose: () => undefined,
    };
    store.setGenerationClient(client);
    try {
      expect(await store.generateMapFromDialog(blended, false)).toBe('applied');
      expect(inputs).toEqual([blended]);
      const classic = generateLandmass(base, size);
      const replacement: Readonly<Record<string, string>> = {
        mountain: 'blended-peak',
        'mountain-trio': 'blended-range',
        'mountain-range': 'blended-range',
        hill: 'foothills',
      };
      expect(classic.symbols.some((symbol) => replacement[symbol.kind])).toBe(
        true,
      );
      expect(store.project.symbols).toEqual(
        classic.symbols.map((symbol) => ({
          ...symbol,
          kind: replacement[symbol.kind] ?? symbol.kind,
        })),
      );
    } finally {
      store.setGenerationClient(null);
    }
  });

  it('Sketched Mountain style survives normalization and the editor while unknown styles stay rejected', async () => {
    const sketched = { ...base, mountainStyle: 'sketched' as const };
    expect(accepted(accepted(sketched))).toEqual(sketched);
    const rejected = validateGenerationOptions({ ...base, mountainStyle: 'Sketched' });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.reason).toContain('mountainStyle');
    const store = TestBed.runInInjectionContext(() => new EditorStore());
    store.loadProject(createMapProject(size));
    store.setGenerationClient({
      generate: async (request) => {
        const response = handleGenerationRequest({ ...request, id: 9 });
        if (!response.ok) throw new Error(response.error);
        return response;
      },
      dispose: () => undefined,
    });
    try {
      expect(await store.generateMapFromDialog(sketched, false)).toBe('applied');
      expect(store.project.settings.generation?.options).toEqual(sketched);
      expect(store.project.symbols).toEqual(generateLandmass(sketched, size).symbols);
    } finally {
      store.setGenerationClient(null);
    }
  });

  it('S7 invalid own Mountain style and unknown keys fail at editor worker and direct boundaries without mutation', async () => {
    const store = TestBed.runInInjectionContext(() => new EditorStore());
    store.loadProject(createMapProject(size));
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 80, y: 80 });
    store.placeSymbol({ x: 180, y: 180 });
    const both = store.project.symbols.map((symbol) => ({ ...symbol }));
    store.undo();
    const project = store.project,
      before = serializeProject(project),
      revision = store.documentRevision();
    const generate = vi.fn<GenerationClient['generate']>();
    store.setGenerationClient({ generate, dispose: () => undefined });
    try {
      for (const input of [
        ...[undefined, null, '', 'Blended', 'rough', 0, true, [], {}, NaN].map(
          (mountainStyle) => ({ ...base, mountainStyle }),
        ),
        { ...base, unknown: true },
      ]) {
        const field = 'mountainStyle' in input ? 'mountainStyle' : 'unknown';
        const checked = validateGenerationOptions(input);
        expect(checked.ok).toBe(false);
        if (checked.ok) throw new Error('Invalid S7 options accepted');
        expect(checked.reason).toContain(field);
        expect(await store.generateMapFromDialog(input, false)).toBe('invalid');
        expect(store.generationMessage()).toContain(field);
        expect(generate).not.toHaveBeenCalled();
        const generator = vi.fn<LandmassGenerator>(() =>
          generateLandmass(base, size),
        );
        const response = handleGenerationRequest(
          { id: 8, options: input, ...size },
          generator,
        );
        expect(response.ok).toBe(false);
        if (response.ok) throw new Error('Worker accepted invalid S7 options');
        expect(response.id).toBe(8);
        expect(response.error).toContain('invalid options:');
        expect(response.error).toContain(field);
        expect(generator).not.toHaveBeenCalled();
        expect(() =>
          Reflect.apply(generateLandmass, undefined, [input, size]),
        ).toThrow(RangeError);
        expect(() =>
          Reflect.apply(generateLandmass, undefined, [input, size]),
        ).toThrow(/Invalid generation options/);
        expect(store.project).toBe(project);
        expect(serializeProject(project)).toBe(before);
        expect(store.documentRevision()).toBe(revision);
        expect(store.canUndo()).toBe(true);
        expect(store.canRedo()).toBe(true);
      }
      store.redo();
      expect(project.symbols).toEqual(both);
      store.undo();
      expect(serializeProject(project)).toBe(before);
    } finally {
      store.setGenerationClient(null);
    }
  });
});
