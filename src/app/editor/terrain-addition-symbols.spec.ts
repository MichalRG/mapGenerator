import { TerrainCode } from '../map/catalog';
import { EditorStore } from './editor-store';
import { createMapProject } from '../map/map-project';
import { MAX_SYMBOLS, MIN_SYMBOL_SCALE, MAX_SYMBOL_SCALE, isSymbolKind } from '../map/symbols';
import { serializeProject } from '../map/project-file';

it('new symbols place select move delete and replay transforms without changing ground', () => {
  for (const kind of ['sea-waves', 'crater']) {
    expect(isSymbolKind(kind), kind).toBe(true); if (!isSymbolKind(kind)) throw new Error(`Missing ${kind}`);
    const s = new EditorStore(); s.loadProject(createMapProject({ width: 256, height: 256 }));
    const terrain = s.project.terrain.slice(), biome = s.project.biome.slice();
    s.selectTool('place-symbol'); s.selectSymbolKind(kind); s.setSymbolScale(1.5);
    for (const effect of ['rotation', 'mirror'] as const) s.setSymbolRandomisation(effect, true);
    s.placeSymbol({ x: 64, y: 64 });
    expect(s.project.symbols[0]?.kind).toBe(kind);
    const placed = { ...s.project.symbols[0] };
    s.undo(); expect(s.project.symbols).toEqual([]); s.redo(); expect(s.project.symbols).toEqual([placed]);
    s.selectTool('select-symbol'); s.selectSymbolAt({ x: 64, y: 64 }); expect(s.selectedSymbolIndex()).toBe(0);
    s.dragSymbol({ x: 512, y: -256 }); s.endSymbolDrag();
    expect(s.project.symbols[0]).toEqual({ ...placed, x: 256, y: 0 });
    s.undo(); expect(s.project.symbols).toEqual([placed]); s.redo();
    s.selectSymbolAt({ x: 256, y: 0 }); s.endSymbolDrag();
    const moved = { ...s.project.symbols[0] };
    for (const restriction of ['locked', 'hidden']) {
      s.setLayerLocked('symbols', restriction === 'locked'); s.setLayerVisible('symbols', restriction !== 'hidden');
      s.selectSymbolAt({ x: 256, y: 0 }); s.dragSymbol({ x: 128, y: 128 }); s.endSymbolDrag();
      expect(s.deleteSelectedSymbol()).toBe(false); expect(s.project.symbols).toEqual([moved]);
    }
    s.setLayerVisible('symbols', true); s.setLayerLocked('symbols', false);
    s.selectSymbolAt({ x: 256, y: 0 }); s.endSymbolDrag();
    expect(s.deleteSelectedSymbol()).toBe(true); s.undo(); expect(s.project.symbols[0]).toEqual({ ...placed, x: 256, y: 0 });
    s.redo(); expect(s.project.symbols).toEqual([]);
    s.selectTool('place-symbol');
    s.setLayerVisible('symbols', true); s.setLayerLocked('symbols', true);
    const locked = serializeProject(s.project);
    s.placeSymbol({ x: 100, y: 100 }); expect(serializeProject(s.project)).toBe(locked);
    s.setLayerVisible('symbols', false); s.setLayerLocked('symbols', false);
    const hidden = serializeProject(s.project);
    const countBefore = s.project.symbols.length;
    s.placeSymbol({ x: 100, y: 100 });
    expect(s.project.symbols.length).toBe(countBefore + 1);
    expect(s.project.symbols[countBefore]).toMatchObject({ kind, x: 100, y: 100, scale: 1.5 });
    const hiddenPlacement = serializeProject(s.project);
    s.undo(); expect(serializeProject(s.project)).toBe(hidden);
    s.redo(); expect(serializeProject(s.project)).toBe(hiddenPlacement);
    expect(s.project.terrain).toEqual(terrain); expect(s.project.biome).toEqual(biome);
  }
});

it('both new symbols obey scatter Land filtering single placement boundaries and symbol capacity', () => {
  for (const kind of ['sea-waves', 'crater']) {
    expect(isSymbolKind(kind), kind).toBe(true); if (!isSymbolKind(kind)) throw new Error(`Missing ${kind}`);
    for (const terrain of [TerrainCode.Land, TerrainCode.Water, TerrainCode.Sea]) for (const onlyLand of [false, true]) {
      const p = createMapProject({ width: 256, height: 256 }); p.terrain.fill(terrain);
      const s = new EditorStore(); s.loadProject(p); s.selectTool('place-symbol'); s.selectSymbolKind(kind);
      s.setSymbolPlacementMode('scatter'); s.setScatterRadius(16); s.setScatterDensity(1); s.setScatterOnlyOnLand(onlyLand);
      s.setSymbolScale(MIN_SYMBOL_SCALE);
      s.beginScatterStroke({ x: 128, y: 128 }); s.endScatterStroke();
      const admitted = terrain === TerrainCode.Land || !onlyLand;
      expect(s.project.symbols.length > 0).toBe(admitted);
      expect(s.project.symbols.every(item => item.kind === kind)).toBe(true);
      if (admitted) { const result = s.project.symbols.map(item => ({ ...item })); s.undo(); expect(s.canUndo()).toBe(false); s.redo(); expect(s.project.symbols).toEqual(result); }
    }
    const s = new EditorStore(); s.loadProject(createMapProject({ width: 256, height: 256 }));
    s.selectTool('place-symbol'); s.selectSymbolKind(kind); s.setSymbolScale(MAX_SYMBOL_SCALE + 1);
    for (const point of [{ x: NaN, y: 0 }, { x: 0, y: Infinity }, { x: -1, y: 0 }, { x: 257, y: 0 }]) s.placeSymbol(point);
    expect(s.project.symbols).toEqual([]); expect(s.canUndo()).toBe(false);
    s.placeSymbol({ x: 0, y: 0 }); expect(s.project.symbols[0]).toMatchObject({ kind, scale: MAX_SYMBOL_SCALE });
    const full = createMapProject({ width: 256, height: 256 });
    full.symbols = Array.from({ length: MAX_SYMBOLS }, () => ({ kind, x: 128, y: 128, scale: 1 }));
    s.loadProject(full); s.selectTool('place-symbol'); s.selectSymbolKind(kind); s.placeSymbol({ x: 64, y: 64 });
    expect(s.project.symbols.length).toBe(MAX_SYMBOLS); expect(s.canUndo()).toBe(false);
  }
});
