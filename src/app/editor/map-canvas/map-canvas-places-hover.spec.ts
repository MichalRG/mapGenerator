import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import {
  EditorStore, type LayerLocking, type LayerVisibility, type MapDetailsChoice, type ItemNotes,
} from '../editor-store';
import { MapEditor } from '../map-editor/map-editor';
import { MapCanvas } from './map-canvas';

interface HoverPointerSeam {
  onPointerMove(event: unknown): void;
  onPointerDown(event: unknown): void;
  onPointerEnd(event: unknown): void;
}

function hoverPointer(x: number, y: number): unknown {
  return { clientX: x, clientY: y, button: 0, pointerId: 1, preventDefault: () => undefined };
}

describe('M3 hover names through the canvas pointer seam', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;
  let handlers: HoverPointerSeam;
  let canvasRoot: HTMLElement;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    fixture.detectChanges();
    await fixture.whenStable();
    store = fixture.debugElement.injector.get(EditorStore);
    const canvas = fixture.debugElement.query(By.directive(MapCanvas));
    handlers = canvas.componentInstance as unknown as HoverPointerSeam;
    canvasRoot = canvas.nativeElement as HTMLElement;
    const stage = canvasRoot.querySelector<HTMLElement>('.stage');
    if (!stage) throw new Error('M3 canvas pointer host missing');
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 512, 512));
    vi.spyOn(stage, 'clientWidth', 'get').mockReturnValue(512);
    vi.spyOn(stage, 'clientHeight', 'get').mockReturnValue(512);
    const project = createMapProject({ width: 512, height: 512 });
    project.symbols.push(
      { kind: 'castle', x: 100, y: 100, scale: 1, name: 'Lower symbol' },
      { kind: 'city', x: 100, y: 100, scale: 1, name: 'Top symbol' },
    );
    const label = {
      text: 'Visible text', x: 100, y: 100, size: 16, font: 'serif' as const, color: 'ink' as const,
      bold: false, italic: false, halo: true, letterSpacing: 0,
    };
    project.labels.push({ ...label, name: 'Lower label' }, { ...label, name: 'Top label' });
    const region = {
      kind: 'region' as const, color: 'violet' as const, borderStyle: 'solid' as const,
      points: [{ x: 60, y: 60 }, { x: 160, y: 60 }, { x: 160, y: 160 }, { x: 60, y: 160 }],
    };
    project.regions.push({ ...region, name: 'Lower region' }, { ...region, name: 'Top region' });
    store.loadProject(project);
    store.setViewportSize(512, 512);
  });

  afterEach(() => {
    fixture.destroy();
    vi.restoreAllMocks();
  });

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function move(x: number, y: number): Promise<void> {
    handlers.onPointerMove(hoverPointer(x, y));
    await settle();
  }

  function tooltip(): HTMLElement | null {
    return canvasRoot.querySelector<HTMLElement>('[role="tooltip"]');
  }

  it('M3 each Select tool hovers only its topmost saved name including locked items without selecting', async () => {
    const cases = [
      { tool: 'select-symbol', layer: 'symbols', name: 'Top symbol' },
      { tool: 'select-label', layer: 'labels', name: 'Top label' },
      { tool: 'select-region', layer: 'regions', name: 'Top region' },
    ] as const;
    for (const entry of cases) {
      store.selectTool(entry.tool);
      const before = serializeProject(store.project);
      const selected = [store.selectedSymbolIndex(), store.selectedLabelIndex(), store.selectedRegionIndex()];
      await move(100, 100);
      expect(tooltip()?.textContent).toBe(entry.name);
      (store as unknown as LayerLocking).setLayerLocked(entry.layer, true);
      await move(100, 100);
      expect(tooltip()?.textContent).toBe(entry.name);
      expect([store.selectedSymbolIndex(), store.selectedLabelIndex(), store.selectedRegionIndex()]).toEqual(selected);
      (store as unknown as LayerLocking).setLayerLocked(entry.layer, false);
      expect(serializeProject(store.project)).toBe(before);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
    }
  });

  it('M3 an unnamed top hit or hidden layer suppresses names underneath after a named hit is shown', async () => {
    const cases = [
      {
        tool: 'select-symbol', layer: 'symbols', name: 'Top symbol',
        select: () => { store.selectSymbolAt({ x: 100, y: 100 }); store.endSymbolDrag(); },
      },
      {
        tool: 'select-label', layer: 'labels', name: 'Top label',
        select: () => { store.selectLabelAt({ x: 100, y: 100 }); store.endLabelDrag(); },
      },
      {
        tool: 'select-region', layer: 'regions', name: 'Top region',
        select: () => { store.selectRegionAt({ x: 100, y: 100 }); store.endRegionDrag(); },
      },
    ] as const;
    for (const entry of cases) {
      store.selectTool(entry.tool);
      await move(100, 100);
      expect(tooltip()?.textContent).toBe(entry.name);
      entry.select();
      (store as unknown as ItemNotes).setSelectedItemName('');
      await move(101, 100);
      expect(tooltip()).toBeNull();
      (store as unknown as ItemNotes).setSelectedItemName(entry.name);
      await move(100, 100);
      expect(tooltip()?.textContent).toBe(entry.name);
      (store as unknown as LayerVisibility).setLayerVisible(entry.layer, false);
      await settle();
      expect(tooltip()).toBeNull();
      await move(100, 100);
      expect(tooltip()).toBeNull();
      (store as unknown as LayerVisibility).setLayerVisible(entry.layer, true);
    }
  });

  it('M3 a shown hover name clears on misses canvas exit drag tool change and modal open', async () => {
    store.selectTool('select-symbol');
    await move(100, 100);
    expect(tooltip()?.textContent).toBe('Top symbol');
    await move(400, 400);
    expect(tooltip()).toBeNull();
    await move(100, 100);
    expect(tooltip()?.textContent).toBe('Top symbol');
    await move(600, 600);
    expect(tooltip()).toBeNull();
    await move(100, 100);
    expect(tooltip()?.textContent).toBe('Top symbol');
    handlers.onPointerDown(hoverPointer(100, 100));
    await settle();
    expect(tooltip()).toBeNull();
    await move(110, 110);
    expect(tooltip()).toBeNull();
    handlers.onPointerEnd(hoverPointer(110, 110));
    await move(110, 110);
    expect(tooltip()?.textContent).toBe('Top symbol');
    store.selectTool('pan');
    await settle();
    expect(tooltip()).toBeNull();
    store.selectTool('select-symbol');
    await move(110, 110);
    expect(tooltip()?.textContent).toBe('Top symbol');
    (store as unknown as MapDetailsChoice).openMapDetails();
    await settle();
    expect(tooltip()).toBeNull();
    await move(110, 110);
    expect(tooltip()).toBeNull();
  });
});
