import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { buildPlacedRegionOutline } from '../map/region-geometry';
import { drawRegion } from '../map/region-render';
import { regionPaletteColor, type PlacedRegion } from '../map/regions';
import { SvgRecordingContext } from '../map/svg-recording-context';
import { SvgDocumentWriter } from '../map/svg-writer';
import { pathThemeColor, projectTheme, type MapTheme } from '../map/themes';
import { EditorStore } from './editor-store';
import { FileDownload } from './file-download';
import { PngEncoder } from './png-export';
import { Toolbar } from './toolbar/toolbar';

const tinted = 'parchment-tinted' as MapTheme;
const region: PlacedRegion = {
  kind: 'region',
  color: 'violet',
  borderStyle: 'dashed',
  points: [
    { x: 10, y: 10 },
    { x: 110, y: 10 },
    { x: 110, y: 100 },
    { x: 10, y: 100 },
  ],
};

function regionPaint(item: PlacedRegion, theme: MapTheme) {
  const writer = new SvgDocumentWriter(128, 128, 'Region edit');
  drawRegion(
    new SvgRecordingContext(
      writer,
      () => null,
      () => null,
    ),
    item,
    buildPlacedRegionOutline(item),
    theme,
  );
  const doc = new DOMParser().parseFromString(
    writer.finish().join(''),
    'image/svg+xml',
  );
  const paths = [...doc.querySelectorAll('path')];
  expect(paths.length).toBeGreaterThan(0);
  return {
    fill: paths
      .find((p) => p.hasAttribute('fill') && p.getAttribute('fill') !== 'none')!
      .getAttribute('fill'),
    stroke: paths
      .find(
        (p) => p.hasAttribute('stroke') && p.getAttribute('stroke') !== 'none',
      )!
      .getAttribute('stroke'),
  };
}

describe('TH2 editor and project compatibility', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;

  async function settle() {
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [
        EditorStore,
        { provide: FileDownload, useValue: { download: vi.fn() } },
        { provide: PngEncoder, useValue: { encode: vi.fn() } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    await settle();
  });

  afterEach(() => {
    fixture.destroy();
    vi.restoreAllMocks();
  });

  it('TH2 selector redraw notification dirties the map but preserves content selection view drafts and history', async () => {
    const select = fixture.nativeElement.querySelector(
      '#map-theme',
    ) as HTMLSelectElement;
    expect(select).not.toBeNull();
    expect(select.value).toBe('coloured');
    expect(
      [...select.options].map((o) => [o.value, o.textContent?.trim()]),
    ).toEqual([
      ['coloured', 'Coloured'],
      ['parchment', 'Parchment'],
      ['parchment-tinted', 'Parchment (tinted)'],
      ['monochrome', 'Monochrome'],
    ]);
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 60, y: 60 });
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 60, y: 60 });
    store.endSymbolDrag();
    store.setViewportSize(800, 600);
    store.zoomIn();
    const selection = store.selectedSymbolIndex(),
      view = { ...store.view() };
    const symbols = JSON.stringify(store.project.symbols),
      terrain = store.project.terrain.slice();
    const biome = store.project.biome.slice();
    const settings = { ...store.project.settings };
    const otherItems = JSON.stringify([
      store.project.paths,
      store.project.regions,
      store.project.labels,
    ]);
    store.markDocumentSaved(store.documentRevision());
    const seen: string[] = [];
    const subscription = store.themeChanged.subscribe((theme) => {
      seen.push(theme);
      expect(store.theme()).toBe(theme);
      expect(store.documentDirty()).toBe(true);
    });
    try {
      select.value = tinted;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await settle();
      expect(store.theme()).toBe(tinted);
      expect(seen).toEqual([tinted]);
      expect(store.selectedSymbolIndex()).toBe(selection);
      expect(store.view()).toEqual(view);
      expect(JSON.stringify(store.project.symbols)).toBe(symbols);
      expect(store.project.terrain).toEqual(terrain);
      expect(store.project.biome).toEqual(biome);
      const afterSettings = { ...store.project.settings };
      delete afterSettings.theme;
      expect(afterSettings).toEqual(settings);
      expect(
        JSON.stringify([
          store.project.paths,
          store.project.regions,
          store.project.labels,
        ]),
      ).toBe(otherItems);
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(store.project.symbols).toEqual([]);
      expect(store.theme()).toBe(tinted);
      expect(store.canRedo()).toBe(true);
      store.setTheme('parchment');
      store.redo();
      expect(JSON.stringify(store.project.symbols)).toBe(symbols);
      store.selectTool('draw-path');
      store.addPathPoint({ x: 15, y: 20 });
      store.addPathPoint({ x: 80, y: 70 });
      const draft = JSON.stringify(store.draftPath());
      expect(store.draftPath()?.length).toBeGreaterThan(0);
      store.setTheme(tinted);
      expect(JSON.stringify(store.draftPath())).toBe(draft);
      expect(store.project.paths).toEqual([]);
    } finally {
      subscription.unsubscribe();
    }
  });

  it('TH2 region edits reset fill and border independently with undoable exact overrides', () => {
    expect(store.setTheme(tinted)).toBe(true);
    store.project.regions.push(structuredClone(region));
    store.selectTool('select-region');
    store.selectRegionAt({ x: 60, y: 60 });
    store.endRegionDrag();
    expect(store.selectedRegionIndex()).toBe(0);
    const preset = regionPaint(store.project.regions[0], tinted);
    expect(preset.fill).not.toBe(
      regionPaletteColor(region.color).toLowerCase(),
    );
    const geometry = JSON.stringify(store.project.regions[0].points);
    expect(store.setRegionFillColor('#1269c7')).toBe(true);
    expect(store.setRegionBorderColor('#e53572')).toBe(true);
    expect(regionPaint(store.project.regions[0], tinted)).toEqual({
      fill: '#1269c7',
      stroke: '#e53572',
    });
    expect(store.setRegionFillColor(undefined)).toBe(true);
    expect(regionPaint(store.project.regions[0], tinted)).toEqual({
      fill: preset.fill,
      stroke: '#e53572',
    });
    store.undo();
    expect(regionPaint(store.project.regions[0], tinted)).toEqual({
      fill: '#1269c7',
      stroke: '#e53572',
    });
    store.redo();
    store.selectRegionAt({ x: 60, y: 60 });
    store.endRegionDrag();
    expect(store.selectedRegionIndex()).toBe(0);
    expect(store.setRegionBorderColor(undefined)).toBe(true);
    expect(regionPaint(store.project.regions[0], tinted)).toEqual(preset);
    expect(JSON.stringify(store.project.regions[0].points)).toBe(geometry);
    expect(store.project.regions[0].borderStyle).toBe('dashed');
  });

  it('TH2 Save Open preserves equal-valued explicit paints and v3 or v4 without reconstructing inherited overrides', () => {
    expect(store.setTheme(tinted)).toBe(true);
    store.project.regions.push(structuredClone(region));
    store.selectTool('select-region');
    store.selectRegionAt({ x: 60, y: 60 });
    store.endRegionDrag();
    const rawFill = regionPaletteColor(region.color).toLowerCase();
    expect(
      store.setRegionFillColor(rawFill),
      'raw preset equality is still an explicit edit',
    ).toBe(true);
    const inheritedBorder = regionPaint(region, tinted).stroke!;
    expect(
      store.setRegionBorderColor(inheritedBorder),
      'inherited RGB equality is still custom',
    ).toBe(true);
    store.project.paths.push({
      kind: 'sea-route',
      width: 4,
      points: [
        { x: 20, y: 115 },
        { x: 100, y: 115 },
      ],
    });
    store.selectTool('select-path');
    store.selectPathAt({ x: 60, y: 115 });
    store.endPathDrag();
    expect(store.selectedPathIndex()).toBe(0);
    const roadColor = pathThemeColor('road', tinted);
    store.setPathColorMode('custom');
    store.setPathColor(roadColor);
    store.selectPathKind('road');
    expect(store.project.paths[0].color).toBe(roadColor);
    expect(store.pathColorMode()).toBe('custom');
    for (const linear of [false, true]) {
      if (linear) store.project.paths[0].geometry = 'linear';
      else delete store.project.paths[0].geometry;
      const legacy = {
        ...store.project,
        settings: { ...store.project.settings, theme: 'parchment' as const },
      };
      const version = JSON.parse(serializeProject(legacy)).version;
      const text = serializeProject(store.project);
      const file = JSON.parse(text);
      expect(file.settings.theme).toBe(tinted);
      expect(file.version).toBe(version);
      expect(file.paths[0].color).toBe(roadColor);
      expect(file.regions[0].fillColor).toBe(rawFill);
      expect(file.regions[0].borderColor).toBe(inheritedBorder);
      const parsed = parseProjectFile(text);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) throw new Error(parsed.error);
      expect(projectTheme(parsed.project)).toBe(tinted);
      expect(parsed.project.paths[0].color).toBe(roadColor);
      expect(parsed.project.regions[0].fillColor).toBe(rawFill);
      expect(parsed.project.regions[0].borderColor).toBe(inheritedBorder);
      delete file.paths[0].color;
      delete file.regions[0].fillColor;
      delete file.regions[0].borderColor;
      const inherited = parseProjectFile(JSON.stringify(file));
      expect(inherited.ok).toBe(true);
      if (!inherited.ok) throw new Error(inherited.error);
      expect(inherited.project.paths[0].color).toBeUndefined();
      expect(inherited.project.regions[0].fillColor).toBeUndefined();
      expect(inherited.project.regions[0].borderColor).toBeUndefined();
    }
    store.setPathColorMode('theme');
    expect(store.project.paths[0].color).toBeUndefined();
  });

  it('TH2 Open preserves legacy normalization and rejects invalid themes without replacing the document', async () => {
    const originalFile = JSON.parse(
      serializeProject(createMapProject({ width: 128, height: 128 })),
    );
    for (const theme of [undefined, 'coloured', 'parchment', 'monochrome']) {
      const file = structuredClone(originalFile);
      if (theme !== undefined) file.settings.theme = theme;
      const legacyTheme = (theme ?? 'coloured') as MapTheme;
      file.paths.push({
        kind: 'road',
        width: 4,
        points: [
          { x: 20, y: 60 },
          { x: 100, y: 60 },
        ],
        color: pathThemeColor('road', legacyTheme),
      });
      const blob = new Blob(['file']);
      Object.defineProperty(blob, 'text', {
        value: async () => JSON.stringify(file),
      });
      await fixture.componentInstance.openFile(blob);
      await settle();
      expect(store.theme()).toBe(legacyTheme);
      expect(store.project.paths[0].color).toBeUndefined();
    }
    for (const theme of [
      'unknown-theme',
      '',
      7,
      null,
      true,
      {},
      ['parchment-tinted'],
    ]) {
      const before = store.project,
        view = { ...store.view() };
      const file = { ...originalFile, settings: { name: 'Invalid', theme } };
      const blob = new Blob(['file']);
      Object.defineProperty(blob, 'text', {
        value: async () => JSON.stringify(file),
      });
      await fixture.componentInstance.openFile(blob);
      await settle();
      expect(fixture.componentInstance.message()).toContain('settings.theme');
      expect(store.project).toBe(before);
      expect(store.view()).toEqual(view);
    }
  });
});
