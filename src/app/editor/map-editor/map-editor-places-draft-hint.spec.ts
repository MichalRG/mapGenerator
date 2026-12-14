import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Point } from '../../map/coordinates';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { EditorStore, type PathEditing, type RegionEditing } from '../editor-store';
import { MapEditor } from './map-editor';

describe('CL1 Places draft hint lifetime', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;
  let root: HTMLElement;
  const hint = 'Finish or cancel the draft first.';
  const points: Point[] = [{ x: 20, y: 20 }, { x: 60, y: 20 }, { x: 60, y: 60 }];

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    fixture.detectChanges();
    await fixture.whenStable();
    store = fixture.debugElement.injector.get(EditorStore);
    root = fixture.nativeElement as HTMLElement;
    const project = createMapProject({ width: 128, height: 128 });
    project.symbols.push({ kind: 'castle', x: 100, y: 100, scale: 1, name: 'Amber Keep' });
    store.loadProject(project);
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 90, y: 90 });
    store.undo();
    expect(store.canRedo()).toBe(true);
    findButton(root, 'Places…').click();
    for (let attempt = 0; attempt < 60; attempt++) {
      await update();
      if (root.querySelector('[aria-label="Places"]')) return;
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    throw new Error('CL1 Places dock did not render');
  });

  afterEach(() => {
    fixture.destroy();
    vi.restoreAllMocks();
  });

  async function update(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function findButton(scope: HTMLElement, name: string): HTMLButtonElement {
    const found = Array.from(scope.querySelectorAll<HTMLButtonElement>('button'))
      .find((element) => (element.getAttribute('aria-label') ?? element.textContent?.trim()) === name);
    if (!found) throw new Error(`CL1 button ${name} missing`);
    return found;
  }

  function panel(): HTMLElement {
    const found = root.querySelector<HTMLElement>('[aria-label="Places"]');
    if (!found) throw new Error('CL1 Places dock missing');
    expect(found.textContent).toContain('Amber Keep');
    return found;
  }

  function row(): HTMLButtonElement {
    const found = Array.from(panel().querySelectorAll<HTMLButtonElement>('button'))
      .find((element) => element.textContent?.includes('Amber Keep'));
    if (!found) throw new Error('CL1 named Places row missing');
    return found;
  }

  function draft(kind: 'path' | 'region'): readonly Point[] | null {
    return kind === 'path' ? (store as unknown as PathEditing).draftPath()
      : (store as unknown as RegionEditing).draftRegion();
  }

  function addPoint(kind: 'path' | 'region', point: Point): void {
    if (kind === 'path') (store as unknown as PathEditing).addPathPoint(point);
    else (store as unknown as RegionEditing).addRegionPoint(point);
  }

  async function block(kind: 'path' | 'region'): Promise<void> {
    store.selectTool(kind === 'path' ? 'draw-path' : 'draw-region');
    for (const point of points) addPoint(kind, point);
    const beforeDraft = draft(kind);
    expect(beforeDraft).not.toBeNull();
    const before = serializeProject(store.project), view = { ...store.view() };
    const tool = store.activeToolId();
    const selections = [store.selectedSymbolIndex(), store.selectedLabelIndex(),
      (store as unknown as RegionEditing).selectedRegionIndex()];
    const undo = store.canUndo(), redo = store.canRedo();
    row().click();
    await update();
    expect(panel().textContent).toContain(hint);
    expect(draft(kind)).toBe(beforeDraft);
    expect(store.view()).toEqual(view);
    expect(store.activeToolId()).toBe(tool);
    expect([store.selectedSymbolIndex(), store.selectedLabelIndex(),
      (store as unknown as RegionEditing).selectedRegionIndex()]).toEqual(selections);
    expect(serializeProject(store.project)).toBe(before);
    expect(store.canUndo()).toBe(undo);
    expect(store.canRedo()).toBe(redo);
  }

  function assertHintGone(): void {
    expect(panel().textContent).not.toContain(hint);
  }

  it('CL1 clears the blocked path hint on finish and allows navigation without reopening Places', async () => {
    await block('path');
    expect((store as unknown as PathEditing).finishPath()).toBe(true);
    await update();
    assertHintGone();
    expect(store.project.paths).toHaveLength(1);
    row().click();
    await update();
    expect(store.activeToolId()).toBe('select-symbol');
    expect(store.selectedSymbolIndex()).toBe(0);
    assertHintGone();
  });

  it('CL1 clears the blocked path hint on cancel and does not revive it for a new draft at the same point', async () => {
    await block('path');
    row().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(draft('path')).toBeNull();
    await update();
    assertHintGone();
    expect(store.project.paths).toHaveLength(0);
    expect(store.canRedo()).toBe(true);
    expect(store.activeToolId()).toBe('pan');
    store.selectTool('draw-path');
    addPoint('path', points[0]);
    await update();
    expect(draft('path')).not.toBeNull();
    assertHintGone();
    row().click();
    await update();
    expect(panel().textContent).toContain(hint);
  });

  it('CL1 keeps the region hint while appending points then clears it on finish', async () => {
    await block('region');
    addPoint('region', { x: 20, y: 60 });
    await update();
    expect(panel().textContent).toContain(hint);
    expect((store as unknown as RegionEditing).finishRegion()).toBe(true);
    await update();
    assertHintGone();
    expect(store.project.regions).toHaveLength(1);
  });

  it('CL1 clears the cancelled region hint even when another draft starts before the UI update', async () => {
    await block('region');
    expect((store as unknown as RegionEditing).cancelRegion()).toBe(true);
    addPoint('region', points[0]);
    await update();
    expect(draft('region')).not.toBeNull();
    expect(store.project.regions).toHaveLength(0);
    expect(store.canRedo()).toBe(true);
    assertHintGone();
    row().click();
    await update();
    expect(panel().textContent).toContain(hint);
  });
});
