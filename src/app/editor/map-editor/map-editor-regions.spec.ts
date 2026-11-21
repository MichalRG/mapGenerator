import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { createMapProject, type MapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import type { PlacedRegion } from '../../map/regions';
import { EditorStore, type RegionEditing, type MapDetailsChoice } from '../editor-store';
import { MapCanvas } from '../map-canvas/map-canvas';
import type { ToolId } from '../tools';
import { Toolbar } from '../toolbar/toolbar';
import { MapEditor } from './map-editor';

interface RegionPointerHandlers {
  onPointerDown(event: unknown): void;
  onPointerMove(event: unknown): void;
  onPointerEnd(event: unknown): void;
}

const regionsOf = (project: MapProject): PlacedRegion[] =>
  (project as unknown as { regions: PlacedRegion[] }).regions;

const tid = (id: string): ToolId => id as unknown as ToolId;
function pointer(x: number, y: number, button = 0): unknown {
  return { clientX: x, clientY: y, button, pointerId: 1, preventDefault: () => undefined };
}

function key(value: string, target: EventTarget = document.body, extra: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true, ...extra });
  target.dispatchEvent(event);
  return event;
}

describe('M2 region tools and input routing in the editor', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;
  let editing: RegionEditing;
  let handlers: RegionPointerHandlers;
  let root: HTMLElement;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    fixture.detectChanges();
    await fixture.whenStable();
    store = fixture.debugElement.injector.get(EditorStore);
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    editing = store as unknown as RegionEditing;
    handlers = fixture.debugElement.query(By.directive(MapCanvas)).componentInstance as unknown as RegionPointerHandlers;
    root = fixture.nativeElement as HTMLElement;
  });

  afterEach(() => {
    document.body.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', code: 'Space', bubbles: true }));
    fixture.destroy();
    vi.restoreAllMocks();
  });

  function click(x: number, y: number, button = 0): void {
    handlers.onPointerDown(pointer(x, y, button));
    handlers.onPointerEnd(pointer(x, y, button));
  }

  function draw(): void {
    store.selectTool(tid('draw-region'));
    click(12, 12);
    click(52, 12);
    click(52, 40);
  }

  it('M2 activates Regions between Paths and Labels and routes primary clicks but not outside or Space pans', async () => {
    const groups = Array.from(root.querySelectorAll('aside.tools [role="group"]')).map((g) => g.getAttribute('aria-label'));
    expect(groups).toContain('Regions');
    expect(groups.indexOf('Regions')).toBe(groups.indexOf('Paths') + 1);
    expect(groups.indexOf('Labels')).toBe(groups.indexOf('Regions') + 1);
    const drawButton = Array.from(root.querySelectorAll<HTMLButtonElement>('aside.tools button')).find((b) => b.textContent?.trim() === 'Draw region');
    const selectButton = Array.from(root.querySelectorAll<HTMLButtonElement>('aside.tools button')).find((b) => b.textContent?.trim() === 'Select region');
    expect(drawButton).toBeDefined();
    expect(selectButton).toBeDefined();
    drawButton?.click();
    fixture.detectChanges();
    expect(store.activeToolId()).toBe('draw-region');
    click(-10, 12);
    click(12, 12, 2);
    click(12, 12);
    expect(editing.draftRegion()).toEqual([{ x: 12, y: 12 }]);
    key(' ', document.body, { code: 'Space' });
    handlers.onPointerDown(pointer(20, 20));
    handlers.onPointerMove(pointer(30, 30));
    handlers.onPointerEnd(pointer(30, 30));
    expect(editing.draftRegion()).toEqual([{ x: 12, y: 12 }]);
    expect(regionsOf(store.project)).toEqual([]);
    expect(store.canUndo()).toBe(false);
  });

  it('M2 routes Enter Escape Delete and Backspace with typing and modal guards', () => {
    draw();
    key('Enter');
    expect(regionsOf(store.project).length).toBe(1);
    expect(editing.selectedRegionIndex()).toBe(-1);
    expect(editing.draftRegion()).toBeNull();
    store.selectTool(tid('select-region'));
    editing.selectRegionAt({ x: 40, y: 24 });
    editing.endRegionDrag();
    expect(editing.selectedRegionIndex()).toBe(0);
    const input = document.createElement('input');
    root.appendChild(input);
    try {
      key('Delete', input);
      key('Backspace', input);
      expect(regionsOf(store.project).length).toBe(1);
      (store as unknown as MapDetailsChoice).openMapDetails();
      expect(store.modalDialogOpen()).toBe(true);
      key('Delete');
      expect(regionsOf(store.project).length).toBe(1);
      (store as unknown as MapDetailsChoice).closeMapDetails();
      store.selectTool(tid('select-region'));
      editing.selectRegionAt({ x: 40, y: 24 });
      editing.endRegionDrag();
      expect(key('Delete').defaultPrevented).toBe(true);
      expect(regionsOf(store.project)).toEqual([]);
      store.undo();
      expect(regionsOf(store.project).length).toBe(1);
      store.selectTool(tid('select-region'));
      editing.selectRegionAt({ x: 40, y: 24 });
      editing.endRegionDrag();
      expect(key('Backspace').defaultPrevented).toBe(true);
      expect(regionsOf(store.project)).toEqual([]);
      store.undo();
      store.selectTool(tid('select-region'));
      editing.selectRegionAt({ x: 0, y: 48 });
      expect(editing.selectedRegionIndex()).toBe(-1);
      key('Delete');
      expect(regionsOf(store.project).length).toBe(1);
      draw();
      key('Escape');
      expect(editing.draftRegion()).toBeNull();
      expect(regionsOf(store.project).length).toBe(1);
    } finally {
      input.remove();
    }
  });

  it('M2 routes handle drags without translating a region from an interior press', () => {
    draw();
    key('Enter');
    store.selectTool(tid('select-region'));
    click(40, 24);
    expect(editing.selectedRegionIndex()).toBe(0);
    const before = regionsOf(store.project)[0].points.map((p) => ({ ...p }));
    handlers.onPointerDown(pointer(40, 24));
    handlers.onPointerMove(pointer(44, 28));
    handlers.onPointerEnd(pointer(44, 28));
    expect(regionsOf(store.project)[0].points).toEqual(before);
    handlers.onPointerDown(pointer(12, 12));
    handlers.onPointerMove(pointer(4, 8));
    expect(regionsOf(store.project)[0].points).toEqual(before);
    handlers.onPointerEnd(pointer(4, 8));
    expect(regionsOf(store.project)[0].points).toEqual([{ x: 4, y: 8 }, ...before.slice(1)]);
    store.undo();
    expect(regionsOf(store.project)[0].points).toEqual(before);
    store.redo();
    expect(regionsOf(store.project)[0].points).toEqual([{ x: 4, y: 8 }, ...before.slice(1)]);
  });

  it('M2 a rejected region Open reports its located error without replacing the map or history', async () => {
    draw();
    key('Enter');
    const before = serializeProject(store.project);
    const project = store.project;
    expect(store.canUndo()).toBe(true);
    const file = JSON.parse(before) as Record<string, unknown>;
    expect(file['regions']).toBeDefined();
    file['regions'] = [{ kind: 'kingdom', color: 'violet', borderStyle: 'dashed', points: [{ x: -1, y: 12 }, { x: 52, y: 12 }, { x: 52, y: 40 }] }];
    const text = JSON.stringify(file);
    const blob = new Blob([text], { type: 'application/json' });
    Object.defineProperty(blob, 'text', { value: async () => text });
    const toolbar = fixture.debugElement.query(By.directive(Toolbar)).componentInstance as Toolbar;
    await toolbar.openFile(blob);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('regions[0].points[0].x');
    expect(store.project).toBe(project);
    expect(serializeProject(store.project)).toBe(before);
    expect(store.canUndo()).toBe(true);
    store.undo();
    expect(regionsOf(store.project)).toEqual([]);
    expect(store.canUndo()).toBe(false);
  });

  it('M2 selected regions activate styling and Place notes in the Properties panel', async () => {
    draw();
    key('Enter');
    store.selectTool(tid('select-region'));
    editing.selectRegionAt({ x: 40, y: 24 });
    editing.endRegionDrag();
    expect(editing.selectedRegionIndex()).toBe(0);
    const properties = root.querySelector<HTMLElement>('aside[aria-label="Properties"]');
    expect(properties).not.toBeNull();
    for (let attempt = 0; attempt < 40; attempt++) {
      fixture.detectChanges();
      await fixture.whenStable();
      const labels = Array.from(properties?.querySelectorAll('label') ?? []).map((l) => l.textContent?.trim());
      if (labels.includes('Kind') && labels.includes('Name')) break;
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    const controlFor = (name: string): HTMLElement | null => {
      const label = Array.from(properties?.querySelectorAll<HTMLLabelElement>('label') ?? []).find((l) => l.textContent?.trim() === name);
      return label?.control ?? properties?.querySelector<HTMLElement>(`[aria-label="${name}"]`) ?? null;
    };
    expect(controlFor('Kind')).not.toBeNull();
    expect(controlFor('Border style')).not.toBeNull();
    expect(controlFor('Name')).not.toBeNull();
    expect(controlFor('Description')).not.toBeNull();
    const color = properties?.querySelector<HTMLInputElement>('input[type="radio"][value="violet"]');
    const colourSelect = Array.from(properties?.querySelectorAll<HTMLSelectElement>('select') ?? []).find((s) => Array.from(s.options).some((o) => o.value === 'violet'));
    expect(color ?? colourSelect).toBeDefined();
  });
});
