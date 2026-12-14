import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import {
  MAX_SYMBOL_SCALE,
  MIN_SYMBOL_SCALE,
  SYMBOL_DESIGN_SIZE,
  type PlacedSymbol,
} from '../../map/symbols';
import { EditorStore } from '../editor-store';
import { FileDownload } from '../file-download';
import { Toolbar } from './toolbar';
import { revealSymbolCategory } from './symbol-picker-test-helpers';

function blobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Cannot read public Fog fixture'));
    reader.readAsText(blob);
  });
}

describe('S10 Fog palette selection and file boundary', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;
  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  function button(label: string): HTMLButtonElement {
    revealSymbolCategory(fixture, label);
    const palette = root.querySelector('[aria-label="Symbol palette"]');
    expect(palette, 'Symbol palette exists').not.toBeNull();
    const found = [
      ...palette!.querySelectorAll<HTMLButtonElement>('button'),
    ].find(
      (element) =>
        (element.getAttribute('aria-label') ?? element.textContent?.trim()) ===
        label,
    );
    expect(found, label).toBeDefined();
    return found!;
  }
  async function open(text: string): Promise<void> {
    const file = new Blob([text], { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => text });
    await fixture.componentInstance.openFile(file);
    await settle();
  }
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [EditorStore],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    root = fixture.nativeElement;
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 512, height: 512 }));
    store.selectTool('place-symbol');
    await settle();
  });
  afterEach(() => {
    fixture.destroy();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('S10 Weather keeps Fog and Cloud and shows feathered translucent mist in the Fog preview', async () => {
    button('Weather').click();
    await settle();
    const category = root.querySelector(
      '[role="radiogroup"][aria-label="Weather"]',
    );
    expect(category).not.toBeNull();
    expect(
      [...category!.querySelectorAll('[role="radio"]')].map((element) =>
        element.getAttribute('aria-label'),
      ),
    ).toEqual(['Fog', 'Cloud', 'Storm cloud', 'Tornado', '3D cloud']);
    const preview = button('Fog').querySelector('svg');
    expect(preview).not.toBeNull();
    const paths = [...preview!.querySelectorAll('path')];
    expect(paths.length).toBeGreaterThan(1);
    for (const path of paths) {
      expect(
        path.getAttribute('stroke') ?? 'none',
        'Fog preview has no ink outline',
      ).toBe('none');
      const id = /^url\(#([^)]+)\)$/.exec(path.getAttribute('fill') ?? '')?.[1];
      expect(id, 'Fog preview uses a feathered fill').toBeDefined();
      const paint = [...preview!.querySelectorAll('radialGradient')].find(
        (element) => element.id === id,
      );
      expect(paint, 'radial paint resolves inside this preview').toBeDefined();
      const stops = [...paint!.querySelectorAll('stop')];
      expect(stops.length).toBeGreaterThan(1);
      const alpha = (stop: Element) => {
        const rgba = /^rgba\(([^)]+)\)$/
          .exec(stop.getAttribute('stop-color') ?? '')?.[1]
          .split(',')
          .map(Number);
        return (
          (rgba?.[3] ?? 1) * Number(stop.getAttribute('stop-opacity') ?? 1)
        );
      };
      expect(alpha(stops[0])).toBeGreaterThan(0);
      expect(alpha(stops.at(-1)!)).toBe(0);
      const opacity = Number(path.getAttribute('fill-opacity') ?? 1);
      expect(opacity).toBeGreaterThan(0);
      expect(opacity * alpha(stops[0])).toBeLessThan(1);
    }
  });

  it('S10 choosing Fog with Random variant off places the existing fog kind', async () => {
    button('Weather').click();
    await settle();
    button('Fog').click();
    await settle();
    const label = [...root.querySelectorAll('label')].find(
      (element) => element.textContent?.trim() === 'Random variant',
    );
    expect(label).toBeDefined();
    const random = label!.querySelector<HTMLInputElement>(
      'input[type="checkbox"]',
    )!;
    expect(random).not.toBeNull();
    if (random.checked) random.click();
    await settle();
    expect(random.checked).toBe(false);
    expect(button('Fog').getAttribute('aria-checked')).toBe('true');
    store.placeSymbol({ x: 120, y: 130 });
    expect(store.project.symbols).toEqual([
      { kind: 'fog', x: 120, y: 130, scale: store.symbolScale() },
    ]);
  });

  it('S10 near-transparent Fog hit area keeps geometric depth selection and layer restrictions', async () => {
    const fog: PlacedSymbol = {
      kind: 'fog',
      x: 160,
      y: 160,
      scale: 1.35,
      rotation: 37,
      mirror: true,
    };
    const half = (SYMBOL_DESIGN_SIZE / 2) * fog.scale;
    const radians = (fog.rotation! * Math.PI) / 180;
    const dx = half * 0.98,
      dy = -half * 0.98;
    const point = {
      x: fog.x + dx * Math.cos(radians) - dy * Math.sin(radians),
      y: fog.y + dx * Math.sin(radians) + dy * Math.cos(radians),
    };
    const lower: PlacedSymbol = {
      kind: 'mountain',
      x: fog.x,
      y: fog.y - 1,
      scale: 2,
    };
    const higher: PlacedSymbol = {
      kind: 'conifer',
      x: fog.x,
      y: fog.y + 1,
      scale: 2,
    };
    for (const state of ['visible', 'higher', 'hidden', 'locked'] as const) {
      const project = createMapProject({ width: 512, height: 512 });
      project.symbols =
        state === 'higher' ? [fog, higher, lower] : [fog, lower];
      store.loadProject(project);
      store.selectTool('select-symbol');
      if (state === 'hidden') store.setLayerVisible('symbols', false);
      if (state === 'locked') store.setLayerLocked('symbols', true);
      store.selectSymbolAt(point);
      if (state === 'hidden' || state === 'locked')
        expect(store.selectedSymbolIndex()).toBe(-1);
      else
        expect(store.project.symbols[store.selectedSymbolIndex()]).toEqual(
          state === 'higher' ? higher : fog,
        );
      store.endSymbolDrag();
    }
    await settle();
  });

  it('S10 Open Save and reopen preserve Fog identity transforms shade metadata and ordinary or v4 version selection', async () => {
    const downloads: Blob[] = [];
    vi.spyOn(TestBed.inject(FileDownload), 'download').mockImplementation(
      (blob) => {
        downloads.push(blob);
      },
    );
    for (const version of [1, 2, 3, 4]) {
      for (const qualifying of [false, true]) {
        if (qualifying && version !== 4) continue;
        const file = JSON.parse(
          serializeProject(createMapProject({ width: 512, height: 512 })),
        );
        file.version = version;
        if (version < 3) delete file.regions;
        const record = {
          kind: 'fog',
          x: 220.5,
          y: 180.25,
          scale: 1.75,
          rotation: -37.5,
          mirror: true,
          shade: -0.37123456789,
          ...(version === 1
            ? {}
            : { name: 'Veil of mists', description: 'Old marsh\nHidden road' }),
        };
        file.symbols = [record];
        if (qualifying)
          file.paths = [
            {
              kind: 'road',
              width: 4,
              geometry: 'linear',
              points: [
                { x: 10, y: 10 },
                { x: 30, y: 40 },
              ],
            },
          ];
        await open(JSON.stringify(file));
        expect(fixture.componentInstance.message()).toBeNull();
        expect(store.project.symbols).toEqual([record]);
        const before = store.project;
        fixture.componentInstance.save();
        expect(fixture.componentInstance.message()).toBeNull();
        const download = downloads.at(-1);
        expect(download, 'Save produces a project download').toBeDefined();
        const saved = await blobText(download!);
        const payload = JSON.parse(saved);
        expect(payload.version).toBe(qualifying ? 4 : 3);
        expect(payload.symbols).toEqual([record]);
        expect(Object.keys(payload.symbols[0]).sort()).toEqual(
          Object.keys(record).sort(),
        );
        await open(saved);
        expect(fixture.componentInstance.message()).toBeNull();
        expect(store.project).not.toBe(before);
        expect(store.project.symbols).toEqual([record]);
        expect(serializeProject(store.project)).toBe(saved);
      }
    }
  });

  it('S10 actual Open rejects malformed Fog transforms shade and artwork fields without replacing project or history', async () => {
    store.placeSymbol({ x: 80, y: 90 });
    store.placeSymbol({ x: 120, y: 130 });
    store.undo();
    const active = store.project,
      before = serializeProject(active);
    const state = [
      store.canUndo(),
      store.canRedo(),
      store.documentRevision(),
      store.documentDirty(),
    ];
    expect(state.slice(0, 2)).toEqual([true, true]);
    for (const version of [1, 2, 3, 4]) {
      for (const [patch, diagnostic] of [
        [{ scale: MIN_SYMBOL_SCALE / 2 }, '.scale'],
        [{ scale: MAX_SYMBOL_SCALE + 1 }, '.scale'],
        [{ rotation: 181 }, '.rotation'],
        [{ rotation: '37' }, '.rotation'],
        [{ mirror: 1 }, '.mirror'],
        [{ shade: 1.01 }, '.shade'],
        [{ shade: -1.01 }, '.shade'],
        [{ shade: null }, '.shade'],
        [{ shade: '0.2' }, '.shade'],
        [{ feather: { x: 0, y: 0, width: 64, height: 16 } }, 'feather'],
        [{ opacity: 0.2 }, 'opacity'],
        [{ fill: '#ffffff' }, 'fill'],
        [{ artwork: [] }, 'artwork'],
      ] as [Record<string, unknown>, string][]) {
        const file = JSON.parse(before);
        file.version = version;
        if (version < 3) delete file.regions;
        file.symbols = [{ kind: 'fog', x: 120, y: 130, scale: 1, ...patch }];
        await open(JSON.stringify(file));
        const alert = root.querySelector('[role="alert"]');
        expect(alert, `${version}: ${JSON.stringify(patch)}`).not.toBeNull();
        expect(alert!.textContent).toContain('symbols[0]');
        expect(alert!.textContent).toContain(diagnostic);
        expect(store.project).toBe(active);
        expect(serializeProject(active)).toBe(before);
        expect([
          store.canUndo(),
          store.canRedo(),
          store.documentRevision(),
          store.documentDirty(),
        ]).toEqual(state);
      }
    }
    store.redo();
    expect(store.project.symbols).toHaveLength(2);
    store.undo();
    expect(serializeProject(store.project)).toBe(before);
  });
});
