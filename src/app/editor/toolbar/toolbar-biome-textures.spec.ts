import type { Signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Observable } from 'rxjs';
import { BiomeCode, TerrainCode } from '../../map/catalog';
import { buildDetailProject } from '../../map/detail-project';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { MAP_THEMES } from '../../map/themes';
import { EditorStore } from '../editor-store';
import { FileDownload } from '../file-download';
import { Toolbar } from './toolbar';

interface BiomeChoice {
  readonly biomeTextures: Signal<boolean>;
  readonly biomeTexturesChanged: Observable<boolean>;
  setBiomeTextures(value: unknown): boolean;
}

function choice(store: EditorStore): BiomeChoice {
  const result = store as unknown as BiomeChoice;
  expect(
    typeof result.setBiomeTextures,
    'T1 provides the validated setting boundary',
  ).toBe('function');
  expect(
    typeof result.biomeTextures,
    'T1 exposes the current map setting',
  ).toBe('function');
  return result;
}

describe('T1 biome texture Properties setting and document transactions', () => {
  let fixture: ComponentFixture<Toolbar>;
  let root: HTMLElement;
  let store: EditorStore;

  async function settle(): Promise<void> {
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
      ],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.selectTool('forest');
    fixture = TestBed.createComponent(Toolbar);
    root = fixture.nativeElement as HTMLElement;
    await settle();
  });

  afterEach(() => {
    store?.setGenerationClient(null);
    fixture?.destroy();
    vi.restoreAllMocks();
  });

  function box(): HTMLInputElement {
    const input = root.querySelector<HTMLInputElement>(
      '[aria-label=Properties] #biome-textures',
    );
    expect(
      input,
      'a biome brush shows the Biome textures control in Properties',
    ).not.toBeNull();
    return input!;
  }

  async function open(text: string): Promise<void> {
    const input = root.querySelector<HTMLInputElement>('input[type=file]');
    expect(input).not.toBeNull();
    const file = new Blob([text]);
    Object.defineProperty(file, 'text', { value: () => Promise.resolve(text) });
    Object.defineProperty(input, 'files', {
      value: [file],
      configurable: true,
    });
    input!.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await settle();
  }

  it('T1 Biome textures sits in Biome settings above a separator and Biome look, and toggles in every theme', async () => {
    expect(root.querySelector('nav.menu-bar #map-biome-textures')).toBeNull();
    for (const theme of MAP_THEMES) {
      store.setTheme(theme);
      await settle();
      const input = box();
      const settings = input.closest('fieldset')!;
      expect(settings.querySelector('legend')?.textContent?.trim()).toBe('Biome settings');
      const label = input.closest('label');
      expect(label?.textContent?.trim()).toBe('Biome textures');
      expect(label?.control).toBe(input);
      expect(input.type).toBe('checkbox');
      expect(input.disabled).toBe(false);
      expect(input.tabIndex).toBeGreaterThanOrEqual(0);
      const separator = settings.nextElementSibling!;
      expect(separator.tagName).toBe('HR');
      expect(separator.nextElementSibling?.querySelector('legend')?.textContent?.trim()).toBe('Biome look');
      expect(input.checked).toBe(false);
      input.focus();
      expect(document.activeElement).toBe(input);
      input.click();
      await settle();
      expect(choice(store).biomeTextures()).toBe(true);
      expect(Reflect.get(store.project.settings, 'biomeTextures')).toBe(true);
      label!.click();
      await settle();
      expect(input.checked).toBe(false);
      expect(choice(store).biomeTextures()).toBe(false);
    }
  });

  it('saves the optional transition checkbox with the project', async () => {
    const transitionBox = () => root.querySelector<HTMLInputElement>('#smooth-biome-transitions')!;
    expect(transitionBox().checked).toBe(false);
    transitionBox().click();
    await settle();
    expect(transitionBox().checked).toBe(true);
    expect(store.project.settings.smoothBiomeTransitions).toBe(true);
    const saved = serializeProject(store.project);

    transitionBox().click();
    await settle();
    expect(transitionBox().checked).toBe(false);
    expect(store.project.settings.smoothBiomeTransitions).toBeUndefined();
    await open(saved);
    expect(transitionBox().checked).toBe(true);
    expect(store.project.settings.smoothBiomeTransitions).toBe(true);
  });

  it('T1 Biome settings shows for every biome brush only and is disabled while a generation runs', async () => {
    for (const tool of ['grass', 'sand', 'rocks', 'forest', 'snow', 'swamp', 'hills'] as const) {
      store.selectTool(tool);
      await settle();
      expect(box().closest('fieldset')?.querySelector('legend')?.textContent?.trim(), tool).toBe('Biome settings');
    }
    for (const tool of ['land', 'sea', 'water', 'place-symbol'] as const) {
      store.selectTool(tool);
      await settle();
      expect(root.querySelector('#biome-textures'), tool).toBeNull();
    }
    store.selectTool('forest');
    await settle();
    store.setGenerationClient({ generate: () => new Promise(() => undefined), dispose() {} });
    void store.generateMap({ seed: 9, style: 'islands', landAmount: 0.4, decorate: false });
    await settle();
    expect(store.generating()).toBe(true);
    expect(box().closest('fieldset')!.disabled).toBe(true);
  });

  it('T1 startup New resized Generate same-size Generate and detail inheritance use map-local defaults', async () => {
    const setting = choice(store);
    expect(setting.biomeTextures()).toBe(false);
    expect(box().checked).toBe(false);
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    setting.setBiomeTextures(true);
    store.setGenerationClient({
      generate: async (request) => {
        const map = createMapProject({
          width: request.width,
          height: request.height,
        });
        map.terrain.fill(TerrainCode.Land);
        map.biome.fill(BiomeCode.Forest);
        return {
          columns: map.columns,
          rows: map.rows,
          terrain: map.terrain,
          biome: map.biome,
          symbols: [],
        };
      },
      dispose() {},
    });
    const options = {
      seed: 11,
      style: 'islands',
      landAmount: 0.4,
      decorate: false,
    };
    expect(
      await store.generateMapFromDialog(options, false, {
        width: 128,
        height: 128,
      }),
    ).toBe('applied');
    expect(setting.biomeTextures()).toBe(true);
    const detail = buildDetailProject(store.project, {
      area: { x: 16, y: 16, width: 64, height: 64 },
      scale: 2,
      name: 'Textured detail',
      addCoastlineDetail: false,
    });
    expect(Reflect.get(detail.settings, 'biomeTextures')).toBe(true);
    store.loadProject(detail);
    await settle();
    expect(box().checked).toBe(true);
    expect(
      await store.generateMapFromDialog(options, false, {
        width: 192,
        height: 128,
      }),
    ).toBe('applied');
    expect(setting.biomeTextures()).toBe(false);
    setting.setBiomeTextures(true);
    store.newProject();
    await settle();
    expect(setting.biomeTextures()).toBe(false);
    expect(box().checked).toBe(false);
    expect(Object.hasOwn(store.project.settings, 'biomeTextures')).toBe(false);
  });

  it('T1 accepted texture toggles dirty once and preserve selection view undo and exact redo', () => {
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 32, y: 32 });
    store.placeSymbol({ x: 80, y: 80 });
    const twoSymbols = JSON.stringify(store.project.symbols);
    store.undo();
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 32, y: 32 });
    expect(store.selectedSymbolIndex()).toBeGreaterThanOrEqual(0);
    store.setViewportSize(800, 600);
    store.zoomIn();
    const state = () => ({
      terrain: Array.from(store.project.terrain),
      biome: Array.from(store.project.biome),
      symbols: JSON.stringify(store.project.symbols),
      paths: JSON.stringify(store.project.paths),
      labels: JSON.stringify(store.project.labels),
      view: { ...store.view() },
      selection: store.selectedSymbolIndex(),
      tool: store.activeToolId(),
    });
    const before = state();
    const setting = choice(store);
    expect(store.canUndo()).toBe(true);
    expect(store.canRedo()).toBe(true);
    const seen: boolean[] = [];
    const subscription = setting.biomeTexturesChanged.subscribe((enabled) => {
      expect(setting.biomeTextures()).toBe(enabled);
      expect(
        Reflect.get(store.project.settings, 'biomeTextures') === true,
      ).toBe(enabled);
      seen.push(enabled);
    });
    try {
      for (const enabled of [true, false]) {
        store.markDocumentSaved(store.documentRevision());
        const revision = store.documentRevision();
        expect(setting.setBiomeTextures(enabled)).toBe(true);
        expect(store.documentDirty()).toBe(true);
        expect(store.documentRevision()).toBe(revision + 1);
        expect(setting.setBiomeTextures(enabled)).toBe(false);
        for (const invalid of [
          undefined,
          null,
          0,
          1,
          'true',
          [],
          {},
          new Boolean(true),
        ]) {
          expect(setting.setBiomeTextures(invalid)).toBe(false);
        }
        expect(store.documentRevision()).toBe(revision + 1);
        expect(state()).toEqual(before);
        expect(store.canUndo()).toBe(true);
        expect(store.canRedo()).toBe(true);
      }
      expect(seen).toEqual([true, false]);
      store.redo();
      expect(JSON.stringify(store.project.symbols)).toBe(twoSymbols);
      store.undo();
      expect(JSON.stringify(store.project.symbols)).toBe(before.symbols);
      expect(setting.biomeTextures()).toBe(false);
    } finally {
      subscription.unsubscribe();
    }
  });

  it('T1 invalid biome texture Open values report the boolean field and preserve the active document', async () => {
    const current = createMapProject({ width: 128, height: 128 });
    Object.assign(current.settings, { biomeTextures: true });
    store.loadProject(current);
    await settle();
    const revision = store.documentRevision();
    const content = serializeProject(current);
    const file = JSON.parse(
      serializeProject(createMapProject({ width: 128, height: 128 })),
    );
    for (const invalid of [
      null,
      0,
      1,
      '',
      'true',
      [],
      [true],
      {},
      { enabled: true },
    ]) {
      file.settings.biomeTextures = invalid;
      await open(JSON.stringify(file));
      expect(
        root.querySelector('nav.menu-bar [role=alert]')?.textContent,
        JSON.stringify(invalid),
      ).toMatch(/settings\.biomeTextures.*boolean/i);
      expect(store.project).toBe(current);
      expect(store.documentRevision()).toBe(revision);
      expect(serializeProject(current)).toBe(content);
      expect(box().checked).toBe(true);
    }
  });
});
