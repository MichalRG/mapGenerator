import { buildDetailProject } from '../map/detail-project';
import { createMapProject } from '../map/map-project';
import { copyPlacedSymbol, type PlacedSymbol } from '../map/symbols';
import { EditorStore } from './editor-store';
import type { GenerationClient } from './generation-client';
import { snapshotProject } from './png-export';

type ShadedSymbol = PlacedSymbol & { shade?: number };

describe('R3 shade copy boundaries', () => {
  it('R3 detail deletion generation and detached export copies retain original shades without resampling', async () => {
    const project = createMapProject({ width: 256, height: 256 });
    project.assets = [
      {
        id: 'arrow',
        name: 'Arrow',
        data:
          'data:image/svg+xml;base64,' +
          btoa(
            '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="4"><path d="M0 0L8 4L0 4Z"/></svg>',
          ),
      },
    ];
    const symbols: ShadedSymbol[] = [
      {
        kind: 'conifer',
        x: 96,
        y: 96,
        scale: 1,
        shade: -0.123456789,
        rotation: 17,
        mirror: true,
      },
      {
        kind: 'custom',
        asset: 'arrow',
        x: 160,
        y: 160,
        scale: 1.37,
        shade: 0.87654321,
      },
      { kind: 'tower', x: 192, y: 192, scale: 0.75 },
    ];
    project.symbols = symbols.map((symbol) => ({ ...symbol }));
    for (const symbol of symbols) {
      const copy = copyPlacedSymbol(symbol);
      expect(copy).toEqual(symbol);
      expect(copy).not.toBe(symbol);
    }
    const snapshot = snapshotProject(project);
    const detail = buildDetailProject(project, {
      area: { x: 64, y: 64, width: 128, height: 128 },
      scale: 2,
      name: 'Detail',
      addCoastlineDetail: false,
    });
    expect(detail.symbols).toEqual(
      symbols.map((symbol) => ({
        ...symbol,
        x: (symbol.x - 64) * 2,
        y: (symbol.y - 64) * 2,
        scale: symbol.scale * 2,
      })),
    );
    expect(snapshot.symbols).toEqual(symbols);
    (project.symbols[0] as ShadedSymbol).shade = 1;
    expect((snapshot.symbols[0] as ShadedSymbol).shade).toBe(symbols[0].shade);
    expect((detail.symbols[0] as ShadedSymbol).shade).toBe(symbols[0].shade);
    project.symbols = symbols.map((symbol) => ({ ...symbol }));
    const store = new EditorStore();
    store.loadProject(project);
    for (const symbol of symbols) {
      store.selectTool('select-symbol');
      store.selectSymbolAt(symbol);
      store.endSymbolDrag();
      expect(store.deleteSelectedSymbol()).toBe(true);
      store.undo();
      expect(store.project.symbols).toEqual(symbols);
      store.redo();
      expect(store.project.symbols).toEqual(
        symbols.filter((item) => item !== symbol),
      );
      store.undo();
    }
    const generated: PlacedSymbol = {
      kind: 'mountain',
      x: 32,
      y: 32,
      scale: 1,
    };
    const client: GenerationClient = {
      generate: async () => ({
        columns: project.columns,
        rows: project.rows,
        terrain: project.terrain.slice(),
        biome: project.biome.slice(),
        symbols: [generated],
      }),
      dispose: () => undefined,
    };
    store.setGenerationClient(client);
    expect(
      await store.generateMapFromDialog(
        { seed: 7, style: 'islands', landAmount: 0.4, decorate: true },
        false,
      ),
    ).toBe('applied');
    expect(store.project.symbols).toEqual([generated]);
    store.undo();
    expect(store.project.symbols).toEqual(symbols);
    store.redo();
    expect(store.project.symbols).toEqual([generated]);
    store.undo();
    expect(store.project.symbols).toEqual(symbols);
  });
});
