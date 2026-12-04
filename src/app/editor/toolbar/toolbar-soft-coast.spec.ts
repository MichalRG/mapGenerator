import type { Signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Observable } from 'rxjs';
import { BiomeCode, TerrainCode } from '../../map/catalog';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { defaultCoastlineColor, defaultSoftCoastColors } from '../../map/coastline-render';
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
    const input = root.querySelector<HTMLInputElement>('[aria-label="Properties"] fieldset.coast #map-soft-coast');
    expect(input, 'Soft coast is available in the Coast fieldset of the Properties panel').not.toBeNull();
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
    expect(root.querySelector('[aria-label="Properties"] label[for=map-soft-coast]')?.textContent?.trim()).toBe('Soft coast');
    expect(root.querySelector('nav.menu-bar #map-soft-coast')).toBeNull();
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

  function slider(key: 'strength' | 'width'): HTMLInputElement | null {
    return root.querySelector<HTMLInputElement>(`[aria-label="Properties"] fieldset.coast #soft-coast-${key}`);
  }

  function valueText(key: 'strength' | 'width'): string | undefined {
    return root.querySelector(`[aria-label="Properties"] fieldset.coast .soft-coast-${key}-value`)?.textContent?.trim();
  }

  it('shows the Coast fieldset only for the Land, Water and Sea brushes and never in the menu bar', async () => {
    for (const tool of ['land', 'water', 'sea'] as const) {
      store.selectTool(tool);
      await settle(fixture);
      const fieldset = root.querySelector('[aria-label="Properties"] fieldset.coast');
      expect(fieldset, tool).not.toBeNull();
      expect(fieldset!.querySelector('legend')?.textContent?.trim()).toBe('Coast');
      expect(box().checked).toBe(false);
      expect(slider('strength'), `${tool}: no sliders while off`).toBeNull();
    }
    for (const tool of ['grass', 'forest', 'place-symbol', 'draw-path', 'add-label'] as const) {
      store.selectTool(tool);
      await settle(fixture);
      expect(root.querySelector('fieldset.coast'), tool).toBeNull();
    }
    expect(root.querySelector('nav.menu-bar #map-soft-coast')).toBeNull();
  });

  it('shows Strength and Width while on and commits slider values on release only', async () => {
    box().click();
    await settle(fixture);
    for (const key of ['strength', 'width'] as const) {
      const input = slider(key)!;
      expect(input, key).not.toBeNull();
      expect(input.type).toBe('range');
      expect([input.min, input.max, input.step]).toEqual(['25', '300', '5']);
      expect(input.value).toBe('100');
      expect(root.querySelector(`label[for=soft-coast-${key}]`)?.textContent?.trim()).toBe(key === 'strength' ? 'Strength' : 'Width');
      expect(valueText(key)).toBe('100 %');
    }
    const revision = store.documentRevision();
    const strength = slider('strength')!;
    strength.value = '200';
    strength.dispatchEvent(new Event('input', { bubbles: true }));
    await settle(fixture);
    expect(valueText('strength')).toBe('200 %');
    expect(store.softCoastStrength()).toBe(1);
    expect(store.documentRevision()).toBe(revision);
    strength.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
    expect(store.softCoastStrength()).toBe(2);
    expect(store.documentRevision()).toBe(revision + 1);
    expect(store.project.settings.softCoastStyle).toEqual({ strength: 2, width: 1 });
    const width = slider('width')!;
    width.value = '50';
    width.dispatchEvent(new Event('input', { bubbles: true }));
    width.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
    expect(valueText('width')).toBe('50 %');
    expect(store.project.settings.softCoastStyle).toEqual({ strength: 2, width: 0.5 });
    box().click();
    await settle(fixture);
    expect(slider('strength')).toBeNull();
  });

  it('remembers strength and width while off, validates them and loads them on New and Open', async () => {
    expect(store.setSoftCoastStrength(1.5)).toBe(false);
    expect(store.setSoftCoast(true)).toBe(true);
    const seen: boolean[] = [];
    const subscription = store.softCoastChanged.subscribe((enabled) => seen.push(enabled));
    try {
      store.selectTool('land');
      store.beginStroke({ x: 20, y: 20 });
      store.endStroke();
      expect(store.canUndo()).toBe(true);
      const undoable = store.canUndo(), redoable = store.canRedo();
      expect(store.markDocumentSaved(store.documentRevision())).toBe(true);
      expect(store.setSoftCoastStrength(1.5)).toBe(true);
      expect(store.documentDirty()).toBe(true);
      expect(store.setSoftCoastStrength(1.5)).toBe(false);
      for (const invalid of [0.2, 3.05, 1.234, '1.5', NaN, null]) expect(store.setSoftCoastStrength(invalid)).toBe(false);
      expect(store.setSoftCoastWidth(0.75)).toBe(true);
      expect([store.canUndo(), store.canRedo()]).toEqual([undoable, redoable]);
      expect(seen).toEqual([true, true]);
    } finally { subscription.unsubscribe(); }
    expect(store.setSoftCoast(false)).toBe(true);
    expect(Object.hasOwn(store.project.settings, 'softCoastStyle')).toBe(false);
    expect(store.softCoastStrength()).toBe(1.5);
    expect(store.setSoftCoast(true)).toBe(true);
    expect(store.project.settings.softCoastStyle).toEqual({ strength: 1.5, width: 0.75 });

    const file = JSON.parse(serializeProject(createMapProject({ width: 128, height: 128 })));
    file.settings.softCoast = true;
    file.settings.softCoastStyle = { strength: 2.5, width: 0.5 };
    await open(JSON.stringify(file));
    expect([store.softCoastStrength(), store.softCoastWidth()]).toEqual([2.5, 0.5]);
    file.settings.softCoastStyle.width = 10;
    await open(JSON.stringify(file));
    expect(root.querySelector('nav.menu-bar [role=alert]')?.textContent).toContain('settings.softCoastStyle.width');
    expect([store.softCoastStrength(), store.softCoastWidth()]).toEqual([2.5, 0.5]);
    store.newProject();
    expect([store.softCoast(), store.softCoastStrength(), store.softCoastWidth()]).toEqual([false, 1, 1]);
  });

  it('drops a drag preview on release at the stored value, blur, the Soft coast toggle and store changes', async () => {
    box().click();
    await settle(fixture);
    const drag = async (key: 'strength' | 'width', value: string) => {
      slider(key)!.value = value;
      slider(key)!.dispatchEvent(new Event('input', { bubbles: true }));
      await settle(fixture);
    };
    await drag('strength', '150');
    await drag('strength', '100');
    slider('strength')!.dispatchEvent(new Event('pointerup', { bubbles: true }));
    await settle(fixture);
    expect(store.setSoftCoastStrength(2.5)).toBe(true);
    await settle(fixture);
    expect(valueText('strength')).toBe('250 %');
    expect(slider('strength')!.value).toBe('250');

    await drag('width', '200');
    slider('width')!.dispatchEvent(new Event('blur'));
    await settle(fixture);
    expect(valueText('width')).toBe('100 %');
    expect(slider('width')!.value).toBe('100');

    await drag('width', '200');
    box().click();
    await settle(fixture);
    box().click();
    await settle(fixture);
    expect(valueText('width')).toBe('100 %');

    await drag('width', '200');
    const file = JSON.parse(serializeProject(createMapProject({ width: 128, height: 128 })));
    file.settings.softCoast = true;
    file.settings.softCoastStyle = { strength: 1, width: 0.5 };
    await open(JSON.stringify(file));
    expect(valueText('width')).toBe('50 %');
    expect(slider('width')!.value).toBe('50');
    expect(slider('width')!.getAttribute('aria-valuetext')).toBe('50 %');
  });

  function colorInput(key: 'coastline' | 'land' | 'water'): HTMLInputElement | null {
    return root.querySelector<HTMLInputElement>(`[aria-label="Properties"] fieldset.coast #coast-color-${key}`);
  }

  function resetButton(key: 'coastline' | 'land' | 'water'): HTMLButtonElement | null {
    return root.querySelector<HTMLButtonElement>(`[aria-label="Properties"] fieldset.coast .coast-color-${key}-reset`);
  }

  async function pick(key: 'coastline' | 'land' | 'water', value: string): Promise<void> {
    colorInput(key)!.value = value;
    colorInput(key)!.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
  }

  it('shows the Coastline colour always and the glow colours under the sliders while soft coast is on', async () => {
    store.selectTool('land');
    await settle(fixture);
    expect(colorInput('coastline')?.type).toBe('color');
    expect(root.querySelector('label[for=coast-color-coastline]')?.textContent?.trim()).toBe('Coastline');
    expect(colorInput('land')).toBeNull();
    expect(colorInput('water')).toBeNull();
    expect(resetButton('coastline')!.disabled).toBe(true);

    const theme = root.querySelector<HTMLSelectElement>('#map-theme')!;
    theme.value = 'parchment';
    theme.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
    expect(colorInput('coastline')!.value).toBe(defaultCoastlineColor('parchment'));

    box().click();
    await settle(fixture);
    expect(root.querySelector('label[for=coast-color-land]')?.textContent?.trim()).toBe('Land glow');
    expect(root.querySelector('label[for=coast-color-water]')?.textContent?.trim()).toBe('Water glow');
    expect(colorInput('land')!.value).toBe(defaultSoftCoastColors('parchment').land);
    expect(colorInput('water')!.value).toBe(defaultSoftCoastColors('parchment').water);
    const rows = Array.from(root.querySelectorAll('fieldset.coast input')).map((input) => input.id);
    expect(rows.indexOf('coast-color-land')).toBeGreaterThan(rows.indexOf('soft-coast-width'));
    expect(rows.indexOf('coast-color-water')).toBeGreaterThan(rows.indexOf('coast-color-land'));
  });

  it('commits colours on change, resets them to the theme and keeps them off the undo history', async () => {
    store.selectTool('sea');
    box().click();
    await settle(fixture);
    const seen: boolean[] = [];
    const subscription = store.softCoastChanged.subscribe((enabled) => seen.push(enabled));
    try {
      expect(store.markDocumentSaved(store.documentRevision())).toBe(true);
      const undoable = store.canUndo(), redoable = store.canRedo();
      await pick('coastline', '#8b4513');
      expect(store.documentDirty()).toBe(true);
      expect(store.coastlineColor()).toBe('#8b4513');
      expect(store.project.settings.coastlineColor).toBe('#8b4513');
      expect(resetButton('coastline')!.disabled).toBe(false);
      await pick('land', '#e8d39a');
      await pick('water', '#40e0d0');
      expect(store.project.settings.softCoastStyle).toEqual({ strength: 1, width: 1, landColor: '#e8d39a', waterColor: '#40e0d0' });
      expect(colorInput('water')!.value).toBe('#40e0d0');
      expect([store.canUndo(), store.canRedo()]).toEqual([undoable, redoable]);
      expect(seen.length).toBe(3);

      resetButton('coastline')!.click();
      await settle(fixture);
      expect(Object.hasOwn(store.project.settings, 'coastlineColor')).toBe(false);
      expect(colorInput('coastline')!.value).toBe(defaultCoastlineColor('coloured'));
      expect(resetButton('coastline')!.disabled).toBe(true);
      resetButton('land')!.click();
      await settle(fixture);
      expect(store.project.settings.softCoastStyle).toEqual({ strength: 1, width: 1, waterColor: '#40e0d0' });
      expect(seen.length).toBe(5);
    } finally { subscription.unsubscribe(); }
    for (const invalid of ['red', '#12', 1, undefined]) {
      expect(store.setCoastlineColor(invalid)).toBe(false);
      expect(store.setSoftCoastWaterColor(invalid)).toBe(false);
    }
    expect(store.setCoastlineColor(null)).toBe(false);
  });

  it('derives the default Water glow from the Lake colour and returns to the theme default after Reset', async () => {
    store.selectTool('water');
    box().click();
    await settle(fixture);
    expect(store.setWaterColor('water', '#7fc8e0')).toBe(true);
    await settle(fixture);
    expect(colorInput('water')!.value).toBe('#bfe4f0');
    expect(store.setWaterColor('water', null)).toBe(true);
    await settle(fixture);
    expect(colorInput('water')!.value).toBe(defaultSoftCoastColors('coloured').water);
  });

  it('remembers the glow colours while soft coast is off and loads colours on New and Open', async () => {
    expect(store.setSoftCoastLandColor('#e8d39a')).toBe(false);
    expect(store.setSoftCoast(true)).toBe(true);
    expect(store.setSoftCoastLandColor('#E8D39A')).toBe(true);
    expect(store.setSoftCoastWaterColor('#40e0d0')).toBe(true);
    expect(store.setCoastlineColor('#8b4513')).toBe(true);
    expect(store.setSoftCoast(false)).toBe(true);
    expect(Object.hasOwn(store.project.settings, 'softCoastStyle')).toBe(false);
    expect(store.project.settings.coastlineColor).toBe('#8b4513');
    expect([store.softCoastLandColor(), store.softCoastWaterColor()]).toEqual(['#e8d39a', '#40e0d0']);
    expect(store.setSoftCoast(true)).toBe(true);
    expect(store.project.settings.softCoastStyle).toEqual({ strength: 1, width: 1, landColor: '#e8d39a', waterColor: '#40e0d0' });

    const file = JSON.parse(serializeProject(createMapProject({ width: 128, height: 128 })));
    file.settings.softCoast = true;
    file.settings.softCoastStyle = { waterColor: '#0000ff' };
    file.settings.coastlineColor = '#00ff00';
    await open(JSON.stringify(file));
    expect([store.coastlineColor(), store.softCoastLandColor(), store.softCoastWaterColor()]).toEqual(['#00ff00', null, '#0000ff']);
    file.settings.coastlineColor = 'red';
    await open(JSON.stringify(file));
    expect(root.querySelector('nav.menu-bar [role=alert]')?.textContent).toContain('settings.coastlineColor');
    expect(store.coastlineColor()).toBe('#00ff00');
    store.newProject();
    expect([store.coastlineColor(), store.softCoastLandColor(), store.softCoastWaterColor()]).toEqual([null, null, null]);
  });
});
