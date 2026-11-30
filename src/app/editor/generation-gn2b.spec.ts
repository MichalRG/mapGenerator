/// <reference types="node" />
import { createHash } from 'node:crypto';
import { TestBed } from '@angular/core/testing';
import { validateGenerationOptions } from '../map/generation-options';
import { createMapProject } from '../map/map-project';
import { serializeProject, parseProjectFile } from '../map/project-file';
import { EditorStore } from './editor-store';
import { handleGenerationRequest } from './generation-protocol';

function hash(value: Uint8Array | object): string {
  return createHash('sha256')
    .update(value instanceof Uint8Array ? value : JSON.stringify(value))
    .digest('hex');
}

describe('GN2b generated document integration', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('GN2b active World generation repeats all outputs and preserves the applied document through Save and Open', async () => {
    const size = { width: 1024, height: 1024 };
    const checked = validateGenerationOptions({
      seed: 42,
      generator: 'world',
      style: 'pangaea',
      landAmount: 0.7,
      mountains: 'normal',
      mountainPasses: 'some',
      decorate: true,
      climatePreset: 'temperate',
      coldNorth: false,
      rivers: 'some',
      settlements: 'many',
      roads: 'all',
      nameSettlements: true,
    });
    if (!checked.ok) throw new Error(checked.reason);
    const first = handleGenerationRequest({
      id: 1,
      options: checked.options,
      ...size,
    });
    const repeat = handleGenerationRequest({
      id: 2,
      options: checked.options,
      ...size,
    });
    expect(first.ok, 'First real generation request').toBe(true);
    expect(repeat.ok, 'Independent repeat generation request').toBe(true);
    if (!first.ok || !repeat.ok) throw new Error('World generation failed');
    const output = first;
    expect(output.paths?.some((path) => path.kind === 'river')).toBe(true);
    expect(output.paths?.some((path) => path.kind === 'road')).toBe(true);
    expect(output.settlementCount).toBeGreaterThan(0);
    expect(output.labels?.length).toBeGreaterThan(0);
    expect(output.symbols.length).toBeGreaterThan(output.settlementCount!);
    for (const field of [
      'terrain',
      'biome',
      'symbols',
      'paths',
      'labels',
    ] as const)
      expect(hash(output[field] ?? []), field).toBe(hash(repeat[field] ?? []));
    const store = TestBed.runInInjectionContext(() => new EditorStore());
    store.loadProject(createMapProject(size));
    store.setGenerationClient({
      generate: async () => output,
      dispose: () => undefined,
    });
    try {
      expect(await store.generateMapFromDialog(checked.options, false)).toBe(
        'applied',
      );
      expect(store.project.terrain).toEqual(output.terrain);
      expect(store.project.biome).toEqual(output.biome);
      expect(store.project.symbols).toEqual(output.symbols);
      expect(store.project.paths).toEqual(output.paths);
      expect(store.project.labels).toEqual(output.labels);
      const saved = serializeProject(store.project);
      const opened = parseProjectFile(saved);
      expect(opened.ok, opened.ok ? '' : opened.error).toBe(true);
      if (!opened.ok) throw new Error(opened.error);
      store.loadProject(opened.project);
      for (const field of [
        'terrain',
        'biome',
        'symbols',
        'paths',
        'labels',
      ] as const)
        expect(store.project[field], `Open ${field}`).toEqual(
          output[field] ?? [],
        );
      expect(serializeProject(store.project)).toBe(saved);
    } finally {
      store.setGenerationClient(null);
    }
  }, 120000);
});
