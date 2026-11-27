/// <reference types="node" />
import { createHash } from 'node:crypto';
import { TestBed } from '@angular/core/testing';
import { EditorStore } from '../editor/editor-store';
import type { GenerationClient } from '../editor/generation-client';
import { generateLandmass } from './landmass';
import { createMapProject } from './map-project';
import { serializeProject } from './project-file';
import { isSymbolKind } from './symbols';

const kinds = ['dot', 'big-dot', 'ringed-dot', 'double-ring', 'star-circle', 'square-dot'];
const options = { seed: 42, style: 'continents' as const, landAmount: 0.4, decorate: true };
const size = { width: 2048, height: 1536 };

describe('S5 unchanged generation', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('S5 preserves pinned S4 terrain biome and complete ordered decorations for a decorated seed', () => {
    const result = generateLandmass(options, size);
    const hash = (value: Uint8Array | string) => createHash('sha256').update(value).digest('hex');
    // Captured at 5b3d2fc7d49d25b09035fc1e96dd8a5bbb4fa4ed before S5 implementation.
    expect(hash(result.terrain)).toBe('fe61db18565836d11831121b8fe38e412c0e7bf647382c69ea7424bf1e6e6f74');
    expect(hash(result.biome)).toBe('ea0ce7bfa1e938ecbb0a661d14066fafeec08c296d70e6858ec9870f932a0d0d');
    expect(hash(JSON.stringify(result.symbols))).toBe('e8bc9223793953d6dfe11a849a5575445c0fb505d794d634b2f31a8ea4c46d09');
    expect(result.symbols.some((symbol) => symbol.kind === 'desert-bush')).toBe(true);
    expect(result.symbols.every((symbol) => !kinds.includes(symbol.kind))).toBe(true);
  });

  it('S5 Generate retains manual markers with Keep existing and removes them on replacement', async () => {
    TestBed.configureTestingModule({});
    const kind: string = 'dot';
    expect(isSymbolKind(kind), 'Dot is an ordinary selectable built-in').toBe(true);
    if (!isSymbolKind(kind)) throw new Error('Missing built-in Dot');
    for (const keep of [true, false]) {
      const store = TestBed.runInInjectionContext(() => new EditorStore());
      const project = createMapProject(size);
      project.symbols.push({ kind, x: 128, y: 128, scale: 1,
        name: 'Retained hamlet', description: 'Manual settlement', rotation: 8, mirror: true });
      store.loadProject(project);
      const before = serializeProject(project);
      const manual = { ...project.symbols[0] };
      const generated = generateLandmass(options, size);
      const client: GenerationClient = {
        generate: async () => generated,
        dispose: () => undefined,
      };
      store.setGenerationClient(client);
      expect(await store.generateMapFromDialog(options, keep)).toBe('applied');
      expect(store.project.symbols).toEqual(keep ? [manual, ...generated.symbols] : generated.symbols);
      store.undo();
      expect(serializeProject(store.project)).toBe(before);
      store.redo();
      expect(store.project.symbols).toEqual(keep ? [manual, ...generated.symbols] : generated.symbols);
      store.setGenerationClient(null);
    }
  });
});
