import type { Signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Observable } from 'rxjs';
import { BiomeCode, TerrainCode } from '../../map/catalog';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { MAP_THEMES } from '../../map/themes';
import { EditorStore } from '../editor-store';
import { FileDownload } from '../file-download';
import { Toolbar } from './toolbar';

interface SoftCoastChoice {
  readonly softCoast: Signal<boolean>;
  readonly softCoastChanged: Observable<boolean>;
  setSoftCoast(input: unknown): boolean;
}

function choice(store: EditorStore): SoftCoastChoice {
  const surface = store as unknown as SoftCoastChoice;
  expect(typeof surface.setSoftCoast, 'B2 exposes its validated map-setting setter').toBe('function');
  expect(typeof surface.softCoast, 'B2 exposes the active map state').toBe('function');
  return surface;
}

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

describe('B2 Soft coast map control and transactions', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [EditorStore, { provide: FileDownload, useValue: { download: vi.fn() } }],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    fixture = TestBed.createComponent(Toolbar);
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  afterEach(() => {
    fixture?.destroy();
    vi.restoreAllMocks();
  });

  function box(): HTMLInputElement {
    const input = root.querySelector<HTMLInputElement>('nav.menu-bar #map-soft-coast');
    expect(input, 'Soft coast is available with the map settings').not.toBeNull();
    return input!;
  }

  async function open(text: string): Promise<void> {
    const input = root.querySelector<HTMLInputElement>('input[type=file]');
    expect(input).not.toBeNull();
    const blob = new Blob(['fixture']);
    Object.defineProperties(blob, {
      text: { value: () => Promise.resolve(text) },
      size: { value: text.length },
    });
    Object.defineProperty(input, 'files', { value: [blob], configurable: true });
    input!.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await settle(fixture);
  }

  it('B2 exposes a labelled native Soft coast checkbox across themes and preserves its selection', async () => {
    expect(box().type).toBe('checkbox');
    expect(box().disabled).toBe(false);
    expect(box().tabIndex).toBeGreaterThanOrEqual(0);
    expect(root.querySelector('nav.menu-bar label[for=map-soft-coast]')?.textContent?.trim()).toBe('Soft coast');
    expect(root.querySelector('nav.menu-bar #map-theme')).not.toBeNull();
    expect(root.querySelector('nav.menu-bar #map-frame')).not.toBeNull();
    expect(root.querySelector('nav.menu-bar #map-compass')).not.toBeNull();
    expect(box().checked).toBe(false);
    box().click();
    await settle(fixture);
    expect(Reflect.get(store.project.settings, 'softCoast')).toBe(true);
    for (const theme of MAP_THEMES) {
      const select = root.querySelector<HTMLSelectElement>('#map-theme')!;
      select.value = theme;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await settle(fixture);
      expect(store.theme()).toBe(theme);
      expect(box().checked).toBe(true);
      expect(box().disabled).toBe(false);
    }
    box().click();
    await settle(fixture);
    expect(box().checked).toBe(false);
    expect(Object.hasOwn(store.project.settings, 'softCoast')).toBe(false);
  });

  it('B2 toggles dirty the document once while preserving redo cells items and view', () => {
    const soft = choice(store);
    store.selectTool('land');
    store.beginStroke({ x: 20, y: 20 });
    store.endStroke();
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 40, y: 40 });
    store.placeSymbol({ x: 80, y: 80 });
    store.undo();
    store.setViewportSize(800, 600);
    store.zoomIn();
    expect(store.canUndo()).toBe(true);
    expect(store.canRedo()).toBe(true);
    const content = () => ({
      terrain: Array.from(store.project.terrain), biome: Array.from(store.project.biome),
      symbols: JSON.stringify(store.project.symbols), paths: JSON.stringify(store.project.paths),
      labels: JSON.stringify(store.project.labels), regions: JSON.stringify(store.project.regions),
      view: { ...store.view() }, tool: store.activeToolId(),
    });
    const before = content();
    const seen: boolean[] = [];
    const subscription = soft.softCoastChanged.subscribe((enabled) => {
      expect(soft.softCoast()).toBe(enabled);
      expect(Reflect.get(store.project.settings, 'softCoast') === true).toBe(enabled);
      seen.push(enabled);
    });
    try {
      for (const enabled of [true, false]) {
        expect(store.markDocumentSaved(store.documentRevision())).toBe(true);
        const revision = store.documentRevision();
        expect(soft.setSoftCoast(enabled)).toBe(true);
        expect(store.documentDirty()).toBe(true);
        expect(store.documentRevision()).toBe(revision + 1);
        expect(soft.setSoftCoast(enabled)).toBe(false);
        for (const invalid of [null, undefined, 'true', 1, [], {}]) expect(soft.setSoftCoast(invalid)).toBe(false);
        expect(store.documentRevision()).toBe(revision + 1);
        expect(content()).toEqual(before);
        expect(store.canUndo()).toBe(true);
        expect(store.canRedo()).toBe(true);
      }
      expect(seen).toEqual([true, false]);
      store.redo();
      expect(store.project.symbols).toHaveLength(2);
      store.undo();
      expect(store.project.symbols).toHaveLength(1);
      expect(soft.softCoast()).toBe(false);
    } finally { subscription.unsubscribe(); }
  });

  it('B2 New resized Generate same-size Generate and consecutive Opens use the correct map state', async () => {
    const soft = choice(store);
    soft.setSoftCoast(true);
    store.setGenerationClient({
      generate: async (request) => {
        const result = createMapProject({ width: request.width, height: request.height });
        result.terrain.fill(TerrainCode.Land);
        result.biome.fill(BiomeCode.Grass);
        return { columns: result.columns, rows: result.rows, terrain: result.terrain, biome: result.biome, symbols: [] };
      },
      dispose() {},
    });
    const options = { seed: 7, style: 'islands', landAmount: 0.4, decorate: false };
    try {
      expect(await store.generateMapFromDialog(options, false, { width: 128, height: 128 })).toBe('applied');
      expect(soft.softCoast()).toBe(true);
      expect(await store.generateMapFromDialog(options, false, { width: 192, height: 128 })).toBe('applied');
      expect(soft.softCoast()).toBe(false);
      soft.setSoftCoast(true);
      store.newProject();
      expect(soft.softCoast()).toBe(false);
      const enabled = JSON.parse(serializeProject(createMapProject({ width: 128, height: 128 })));
      enabled.settings.softCoast = true;
      await open(JSON.stringify(enabled));
      expect(box().checked).toBe(true);
      expect(soft.softCoast()).toBe(true);
      await open(serializeProject(createMapProject({ width: 128, height: 128 })));
      expect(box().checked).toBe(false);
      expect(soft.softCoast()).toBe(false);
    } finally { store.setGenerationClient(null); }
  });

  it('B2 invalid Soft coast Open values show the located boolean error without replacing the active map', async () => {
    const source = JSON.parse(serializeProject(store.project));
    const enabled = createMapProject({ width: 128, height: 128 });
    Object.assign(enabled.settings, { softCoast: true });
    store.loadProject(enabled);
    await settle(fixture);
    const project = store.project;
    const text = serializeProject(project), revision = store.documentRevision();
    for (const invalid of [null, 0, 1, '', 'true', [], [true], {}, { enabled: true }]) {
      source.settings.softCoast = invalid;
      await open(JSON.stringify(source));
      const alert = root.querySelector('nav.menu-bar [role=alert]');
      expect(alert?.textContent, JSON.stringify(invalid)).toContain('settings.softCoast must be a boolean');
      expect(store.project).toBe(project);
      expect(serializeProject(project)).toBe(text);
      expect(store.documentRevision()).toBe(revision);
      expect(box().checked).toBe(true);
    }
  });
});
