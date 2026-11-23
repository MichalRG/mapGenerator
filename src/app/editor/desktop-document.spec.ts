import { EditorStore } from './editor-store';
import { type DesktopDocumentState } from './desktop-bridge';
import { createMapProject } from '../map/map-project';
import { serializeProject } from '../map/project-file';
import { TerrainCode, BiomeCode } from '../map/catalog';
import { type GenerationClient } from './generation-client';

describe('DK1 document checkpoints', () => {
  let store: EditorStore;
  let documentState: DesktopDocumentState;

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    documentState = store as unknown as DesktopDocumentState;
  });

  function checkpoint(): void {
    expect(documentState.markDocumentSaved(documentState.documentRevision())).toBe(true);
    expect(documentState.documentDirty()).toBe(false);
  }

  function changed(edit: () => void): void {
    checkpoint();
    const before = documentState.documentRevision();
    edit();
    expect(documentState.documentRevision()).toBeGreaterThan(before);
    expect(documentState.documentDirty()).toBe(true);
    expect(documentState.markDocumentSaved(before)).toBe(false);
    expect(documentState.documentDirty()).toBe(true);
  }

  it('DK1 persisted settings metadata icons and textures each invalidate the saved checkpoint', () => {
    const svg = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    const edits: (() => void)[] = [
      () => { store.setMapTitle('Northreach'); },
      () => { store.setMapDescription('A northern realm'); },
      () => { store.setTheme('parchment'); },
      () => { store.setBorderFrame(true); },
      () => { store.setCompassRose(true); },
      () => { store.setLayerVisible('labels', false); },
      () => { store.setLayerLocked('paths', true); },
      () => { store.moveLayer('symbols', 'up'); },
      () => { expect(store.addIcons(store.project, [{ name: 'North', data: svg }])).not.toHaveLength(0); },
      () => { expect(store.removeIcon(store.icons()[0].id)).toBe(true); },
      () => { expect(store.setTexture(store.project, 'land', { name: 'Paper', data: png })).toBe(true); },
      () => { expect(store.removeTexture('land')).toBe(true); },
    ];
    for (const edit of edits) changed(edit);
  });

  it('DK1 item edits and Undo back to saved contents remain dirty until an exact checkpoint', () => {
    const saved = serializeProject(store.project);
    changed(() => {
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 64, y: 64 });
    });
    const beforeUndo = documentState.documentRevision();
    store.undo();
    expect(documentState.documentRevision()).toBeGreaterThan(beforeUndo);
    expect(documentState.documentDirty()).toBe(true);
    expect(serializeProject(store.project)).toBe(saved);
    checkpoint();
    changed(() => store.redo());
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 64, y: 64 });
    changed(() => store.setSelectedItemName('Watchtower'));
    changed(() => {
      store.selectTool('add-label');
      store.placeLabel({ x: 64, y: 64 });
    });
    changed(() => {
      store.selectTool('draw-path');
      store.addPathPoint({ x: 20, y: 20 });
      store.addPathPoint({ x: 90, y: 90 });
      expect(store.finishPath()).toBe(true);
    });
    changed(() => {
      store.selectTool('draw-region');
      store.addRegionPoint({ x: 20, y: 20 });
      store.addRegionPoint({ x: 100, y: 20 });
      store.addRegionPoint({ x: 60, y: 100 });
      expect(store.finishRegion()).toBe(true);
    });
  });

  it('DK1 live terrain symbol path and label mutations are dirty before their history commits', () => {
    store.selectTool('land');
    changed(() => store.beginStroke({ x: 32, y: 32 }));
    const strokeRevision = documentState.documentRevision();
    store.endStroke();
    expect(documentState.documentRevision()).toBe(strokeRevision);
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 64, y: 64 });
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 64, y: 64 });
    changed(() => store.dragSymbol({ x: 80, y: 80 }));
    const symbolRevision = documentState.documentRevision();
    store.endSymbolDrag();
    expect(documentState.documentRevision()).toBe(symbolRevision);
    store.selectTool('draw-path');
    store.addPathPoint({ x: 16, y: 16 });
    store.addPathPoint({ x: 96, y: 16 });
    store.finishPath();
    store.selectTool('select-path');
    store.selectPathAt({ x: 16, y: 16 });
    changed(() => store.dragPath({ x: 24, y: 32 }));
    const pathRevision = documentState.documentRevision();
    store.endPathDrag();
    expect(documentState.documentRevision()).toBe(pathRevision);
    store.selectTool('add-label');
    store.placeLabel({ x: 64, y: 64 });
    store.selectTool('select-label');
    store.selectLabelAt({ x: 64, y: 64 });
    changed(() => store.dragLabel({ x: 90, y: 90 }));
    const labelRevision = documentState.documentRevision();
    store.endLabelDrag();
    expect(documentState.documentRevision()).toBe(labelRevision);
  });

  it('DK1 view tools selections drafts rejected edits and empty history do not dirty a project', () => {
    const project = store.project;
    project.symbols.push({ kind: 'castle', x: 64, y: 64, scale: 1 });
    store.selectTool('draw-region');
    store.addRegionPoint({ x: 16, y: 16 });
    store.addRegionPoint({ x: 100, y: 16 });
    store.addRegionPoint({ x: 50, y: 100 });
    store.finishRegion();
    store.loadProject(project);
    checkpoint();
    const before = documentState.documentRevision();
    store.undo();
    store.redo();
    store.setViewportSize(600, 400);
    store.panBy(4, 8);
    store.zoomIn();
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 64, y: 64 });
    expect(store.selectedSymbolIndex()).toBe(0);
    store.selectTool('draw-path');
    store.addPathPoint({ x: 10, y: 10 });
    store.addPathPoint({ x: 90, y: 90 });
    expect(store.draftPath()).not.toBeNull();
    store.cancelPath();
    store.selectTool('draw-region');
    store.addRegionPoint({ x: 16, y: 16 });
    store.addRegionPoint({ x: 100, y: 16 });
    store.addRegionPoint({ x: 50, y: 100 });
    expect(store.draftRegion()).not.toBeNull();
    store.cancelRegion();
    store.setTheme('coloured');
    store.setTheme('invalid');
    store.setMapTitle(store.project.settings.name);
    store.setBorderFrame(false);
    store.setLayerVisible('labels', true);
    store.setLayerLocked('labels', false);
    store.reportCanvasProblem('A transient message');
    store.selectTool('select-region');
    store.selectRegionAt({ x: 50, y: 50 });
    store.selectRegionAt({ x: 16, y: 16 });
    store.dragRegionPoint({ x: 24, y: 24 });
    expect(store.regionDragPreview()).not.toBeNull();
    expect(store.project.regions[0].points[0]).toEqual({ x: 16, y: 16 });
    expect(documentState.documentRevision()).toBe(before);
    expect(documentState.documentDirty()).toBe(false);
  });

  it('DK1 identical textures and no-change generation keep a clean checkpoint while applied generation dirties it', async () => {
    const texture = { name: 'Paper', data: 'data:image/png;base64,iVBORw0KGgo=' };
    store.setTexture(store.project, 'land', texture);
    checkpoint();
    const before = documentState.documentRevision();
    store.setTexture(store.project, 'land', { ...texture });
    const generate = vi.fn(async () => ({
      columns: store.project.columns, rows: store.project.rows,
      terrain: store.project.terrain.slice(), biome: store.project.biome.slice(), symbols: [],
    }));
    store.setGenerationClient({ generate, dispose: vi.fn() } as GenerationClient);
    const options = { seed: 1, style: 'islands', landAmount: 0.4, decorate: false };
    await store.generateMap(options);
    expect(documentState.documentRevision()).toBe(before);
    expect(documentState.documentDirty()).toBe(false);
    generate.mockImplementationOnce(async () => {
      const terrain = store.project.terrain.slice(), biome = store.project.biome.slice();
      terrain[0] = TerrainCode.Land;
      biome[0] = BiomeCode.Grass;
      return { columns: store.project.columns, rows: store.project.rows, terrain, biome, symbols: [] };
    });
    expect(await store.generateMap(options)).toBe('applied');
    expect(documentState.documentDirty()).toBe(true);
  });

  it('DK1 New and loaded projects start clean and reject checkpoints from earlier projects', () => {
    changed(() => store.setTheme('parchment'));
    const old = documentState.documentRevision();
    store.newProject();
    expect(documentState.documentRevision()).toBeGreaterThan(old);
    expect(documentState.documentDirty()).toBe(false);
    expect(documentState.markDocumentSaved(old)).toBe(false);
    const fresh = documentState.documentRevision();
    store.loadProject(createMapProject({ width: 64, height: 64 }));
    expect(documentState.documentRevision()).toBeGreaterThan(fresh);
    expect(documentState.documentDirty()).toBe(false);
  });
});
