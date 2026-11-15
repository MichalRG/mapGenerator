import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TerrainCode } from '../../map/catalog';
import { fitView } from '../../map/coordinates';
import { createMapProject } from '../../map/map-project';
import { EditorStore } from '../editor-store';
import { MapCanvas } from './map-canvas';

function createProject(width: number, height: number) {
  return createMapProject({ width, height });
}

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

function spaceEvent(type: 'keydown' | 'keyup'): KeyboardEvent {
  return new KeyboardEvent(type, { key: ' ', code: 'Space', bubbles: true, cancelable: true });
}

function press(target: EventTarget): KeyboardEvent {
  const event = spaceEvent('keydown');
  target.dispatchEvent(event);
  return event;
}

function release(target: EventTarget): KeyboardEvent {
  const event = spaceEvent('keyup');
  target.dispatchEvent(event);
  return event;
}

/** The pointer handlers are private and not wired under jsdom, so the specs call them directly. */
interface PointerHandlers {
  onPointerDown(e: unknown): void;
  onPointerMove(e: unknown): void;
  onPointerEnd(e: unknown): void;
}

function pointer(button: number, x: number, y: number, pointerId = 1) {
  return { button, clientX: x, clientY: y, pointerId, preventDefault: () => undefined };
}

describe('MapCanvas follows a replaced project (jsdom, 2D context forced to null)', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let store: EditorStore;
  let handlers: PointerHandlers;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [EditorStore],
    }).compileComponents();
    fixture = TestBed.createComponent(MapCanvas);
    store = TestBed.inject(EditorStore);
    handlers = fixture.componentInstance as unknown as PointerHandlers;
    await settle(fixture);
    // A 1024 px viewport shows the 2048 map at 50%, so screen points map to twice their value.
    store.setViewportSize(1024, 1024);
    store.resetView();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function land(): boolean {
    return store.project.terrain.some((v) => v === TerrainCode.Land);
  }

  it('does not prevent the Space keyup after a pan that a new project interrupted', () => {
    press(document.body);
    handlers.onPointerDown(pointer(0, 100, 100));
    store.newProject();
    expect(release(document.body).defaultPrevented).toBe(false);
  });

  it('does not prevent the Space keyup after a pan that a loaded project interrupted', () => {
    press(document.body);
    handlers.onPointerDown(pointer(0, 100, 100));
    store.loadProject(createProject(1000, 600));
    expect(release(document.body).defaultPrevented).toBe(false);
  });

  it('still prevents the Space keyup after a pan that no replacement interrupted', () => {
    press(document.body);
    handlers.onPointerDown(pointer(0, 100, 100));
    handlers.onPointerEnd(pointer(0, 100, 100));
    expect(release(document.body).defaultPrevented).toBe(true);
  });

  it('stops an active pan when the project is replaced', () => {
    press(document.body);
    handlers.onPointerDown(pointer(0, 100, 100));
    handlers.onPointerMove(pointer(0, 130, 120));
    expect(store.view().x).toBe(fitView(2048, 2048, 1024, 1024).x + 30);
    store.newProject();
    const fitted = store.view();
    expect(fitted).toEqual(fitView(2048, 2048, 1024, 1024));
    handlers.onPointerMove(pointer(0, 200, 200));
    expect(store.view()).toEqual(fitted);
  });

  it('stops a Pan-tool pan when the project is replaced', () => {
    store.selectTool('pan');
    handlers.onPointerDown(pointer(0, 100, 100));
    handlers.onPointerMove(pointer(0, 110, 110));
    store.newProject();
    const fitted = store.view();
    handlers.onPointerMove(pointer(0, 300, 300));
    expect(store.view()).toEqual(fitted);
  });

  it('stops a canvas stroke when the project is replaced, so the new project stays unpainted', () => {
    handlers.onPointerDown(pointer(0, 100, 100));
    expect(land()).toBe(true);
    store.newProject();
    handlers.onPointerMove(pointer(0, 160, 160));
    handlers.onPointerEnd(pointer(0, 160, 160));
    expect(land()).toBe(false);
    expect(store.canUndo()).toBe(false);
  });

  it('paints into the new project after the interrupted Space pan, with no Space held', () => {
    press(document.body);
    handlers.onPointerDown(pointer(0, 100, 100));
    store.newProject();
    release(document.body);

    store.selectTool('land');
    handlers.onPointerDown(pointer(0, 100, 100));
    handlers.onPointerMove(pointer(0, 120, 120));
    handlers.onPointerEnd(pointer(0, 120, 120));
    expect(land()).toBe(true);
    expect(store.canUndo()).toBe(true);
    // Screen (100,100) is map (200,200) at 50% zoom: cell 50,50.
    expect(store.project.terrain[50 * store.project.columns + 50]).toBe(TerrainCode.Land);
  });

  it('paints into a loaded 1000x600 project after the interrupted Space pan', () => {
    const project = createProject(1000, 600);
    press(document.body);
    handlers.onPointerDown(pointer(0, 100, 100));
    store.loadProject(project);
    expect(release(document.body).defaultPrevented).toBe(false);

    const scale = store.view().scale;
    const view = store.view();
    handlers.onPointerDown(pointer(0, view.x + 100 * scale, view.y + 100 * scale));
    handlers.onPointerEnd(pointer(0, view.x + 100 * scale, view.y + 100 * scale));
    expect(store.project).toBe(project);
    expect(project.terrain[25 * project.columns + 25]).toBe(TerrainCode.Land);
    expect(store.canUndo()).toBe(true);
  });

  it('keeps following later replacements', () => {
    for (let i = 0; i < 3; i++) {
      press(document.body);
      handlers.onPointerDown(pointer(0, 100, 100));
      store.newProject();
      expect(release(document.body).defaultPrevented).toBe(false);
    }
  });

  it('does not throw when the project is replaced while the canvas is unsupported', () => {
    expect(() => store.newProject()).not.toThrow();
    expect(() => store.loadProject(createProject(40, 40))).not.toThrow();
  });

  it('does not throw when the project is replaced after the canvas is destroyed', () => {
    fixture.destroy();
    expect(() => store.newProject()).not.toThrow();
  });
});
