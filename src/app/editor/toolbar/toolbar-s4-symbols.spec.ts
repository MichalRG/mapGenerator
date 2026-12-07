import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { ISO_KINDS } from '../../map/symbol-categories';
import { MAX_SYMBOL_SCALE, MIN_SYMBOL_SCALE, symbolEntry } from '../../map/symbols';
import { EditorStore } from '../editor-store';
import { Toolbar } from './toolbar';

const additions = [
  ['Trees', ['Conifer tree', 'Deciduous tree', 'Conifer group', 'Deciduous group', 'Dead tree', 'Jungle tree', 'Palm tree', 'Bush', 'Desert bush', 'Fruit tree', 'Orchard', 'Flat conifer', 'Flat conifer group', 'Flat deciduous tree', 'Flat deciduous group', '3D deciduous tree', '3D deciduous trees', '3D conifer', '3D conifers']],
  ['Landmarks', ['Ancient ruins', 'Temple', 'Cave entrance', 'Mine', 'Volcano', 'Bridge', 'Oasis', 'Crater', '3D ruins', '3D temple', '3D cave', '3D cave (outlined)', '3D mine', '3D mine (outlined)', '3D bridge', '3D oasis']],
  ['Weather', ['Fog', 'Cloud', 'Storm cloud', 'Tornado', 'Sea waves', '3D cloud']],
] as const;

describe('S4 visible palette and rejected Open', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;
  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const button = (label: string): HTMLButtonElement => {
    const palette = root.querySelector('[role="group"][aria-label="Symbol palette"]');
    expect(palette, 'visible symbol palette').not.toBeNull();
    const found = Array.from(palette!.querySelectorAll<HTMLButtonElement>('button'))
      .find((element) => (element.getAttribute('aria-label') ?? element.textContent?.trim()) === label);
    expect(found, label).toBeDefined();
    if (!found) throw new Error(`Missing palette control ${label}`);
    return found;
  };
  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [Toolbar], providers: [EditorStore] }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    root = fixture.nativeElement;
    document.body.appendChild(root);
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 512, height: 512 }));
    store.selectTool('place-symbol');
    await settle();
  });
  afterEach(() => {
    fixture.destroy();
    root.remove();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('CL3 Open rejects version 5 with valid S4 symbols without changing the active document or history', async () => {
    store.placeSymbol({ x: 80, y: 90 });
    store.placeSymbol({ x: 120, y: 130 });
    store.undo();
    expect(store.canUndo()).toBe(true);
    expect(store.canRedo()).toBe(true);
    const project = store.project;
    const before = serializeProject(project);
    const state = [store.canUndo(), store.canRedo(), store.documentRevision()];
    const payload = JSON.parse(before);
    payload.version = 5;
    payload.symbols = ['jungle-tree', 'palm-tree', 'bush', 'desert-bush', 'oasis', 'fog', 'cloud']
      .map((kind, index) => ({ kind, x: 30 + index * 40, y: 100, scale: 1 }));
    const text = JSON.stringify(payload);
    const file = new Blob([text], { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => text });
    await fixture.componentInstance.openFile(file);
    await settle();
    const alert = root.querySelector<HTMLElement>('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert!.hidden).toBe(false);
    expect(alert!.textContent).toMatch(/unsupported project version 5/i);
    expect(store.project).toBe(project);
    expect(serializeProject(project)).toBe(before);
    expect([store.canUndo(), store.canRedo(), store.documentRevision()]).toEqual(state);
  });

  it('S4 palette supports pointer and keyboard selection while invalid nature files leave the active document intact', async () => {
    const palette = root.querySelector('[aria-label="Symbol palette"]');
    expect(palette).not.toBeNull();
    const categoryNames = Array.from(palette!.querySelectorAll('button'))
      .map((element) => element.getAttribute('aria-label') ?? element.textContent?.trim());
    expect(categoryNames.indexOf('Weather')).toBe(categoryNames.indexOf('Sea') + 1);
    for (const [category, labels] of additions) {
      const selectedBefore = store.activeSymbolKind();
      const before = serializeProject(store.project);
      button(category).click();
      await settle();
      expect(store.activeSymbolKind()).toBe(selectedBefore);
      expect(serializeProject(store.project)).toBe(before);
      const group = root.querySelector(`[role="radiogroup"][aria-label="${category}"]`);
      expect(group, category).not.toBeNull();
      expect(Array.from(group!.querySelectorAll('[role="radio"]')).map((element) => element.getAttribute('aria-label'))).toEqual(labels);
      for (const label of labels) {
        button(label).click();
        await settle();
        expect(button(label).getAttribute('aria-checked')).toBe('true');
        expect(button(label).querySelector('svg path')).not.toBeNull();
        const entry = symbolEntry(store.activeSymbolKind())!;
        const paths = Array.from(button(label).querySelectorAll('svg path'));
        const alpha = paths.flatMap((path) => (['fill', 'stroke'] as const).flatMap((paint) => {
          const value = path.getAttribute(paint);
          if (!value || value === 'none') return [];
          return [Number(path.getAttribute(`${paint}-opacity`) ?? 1) * Number(path.getAttribute('opacity') ?? 1)];
        }));
        expect(alpha.length).toBeGreaterThan(0);
        if (label === 'Fog') expect(alpha.every((value) => value > 0 && value < 1)).toBe(true);
        else if (ISO_KINDS.includes(entry.kind))
          expect(alpha).toEqual(entry.art.flatMap((shape) => [shape.fill, shape.stroke].filter((color) => color !== null).map(() => shape.opacity ?? 1)));
        else expect(alpha.every((value) => value === 1)).toBe(true);
        for (const [index, path] of paths.entries()) {
          if (label === 'Fog') {
            const id = /^url\(#([^)]+)\)$/.exec(path.getAttribute('fill') ?? '')?.[1];
            expect(id, 'Fog uses a feathered fill').toBeDefined();
            const gradient = [...button(label).querySelectorAll('radialGradient')].find((element) => element.id === id);
            expect(gradient, 'Fog radial paint resolves inside its thumbnail').toBeDefined();
            const stops = [...gradient!.querySelectorAll('stop')];
            expect(stops.length).toBeGreaterThan(1);
            expect(stops.every((stop) => stop.getAttribute('stop-color') === entry.art[index].fill)).toBe(true);
            expect(Number(stops[0].getAttribute('stop-opacity') ?? 1)).toBeGreaterThan(0);
            expect(Number(stops.at(-1)!.getAttribute('stop-opacity') ?? 1)).toBe(0);
          } else expect(path.getAttribute('fill')).toBe(entry.art[index].fill ?? 'none');
          expect(path.getAttribute('stroke')).toBe(entry.art[index].stroke ?? 'none');
        }
      }
      button(labels[0]).focus();
      for (const label of [...labels.slice(1), labels[0]]) {
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
        await settle();
        expect(document.activeElement).toBe(button(label));
        expect(button(label).getAttribute('aria-checked')).toBe('true');
      }
      expect(serializeProject(store.project)).toBe(before);
      button('Back to categories').click();
      await settle();
    }
    store.placeSymbol({ x: 80, y: 90 });
    const project = store.project;
    const before = serializeProject(project);
    const undo = store.canUndo();
    const redo = store.canRedo();
    const revision = store.documentRevision();
    const malformed: [Record<string, unknown>, string][] = [
      [{ x: -1 }, '.x'], [{ x: project.width + 1 }, '.x'],
      [{ y: -1 }, '.y'], [{ y: project.height + 1 }, '.y'],
      [{ scale: MIN_SYMBOL_SCALE / 2 }, '.scale'],
      [{ scale: MAX_SYMBOL_SCALE + 1 }, '.scale'],
      [{ rotation: 181 }, '.rotation'], [{ rotation: '0' }, '.rotation'],
      [{ mirror: 'true' }, '.mirror'], [{ opacity: 0.3 }, 'opacity'],
      [{ kind: 'unknown-S4-kind' }, '.kind'],
    ];
    for (const kind of ['jungle-tree', 'palm-tree', 'bush', 'desert-bush', 'oasis', 'fog', 'cloud']) {
      for (const version of [1, 2, 3, 4]) {
        for (const [patch, diagnostic] of malformed) {
          const file = JSON.parse(before);
          file.version = version;
          if (version < 3) delete file.regions;
          file.symbols = [{ kind: 'ship', x: 10, y: 10, scale: 1 }, { kind, x: 30, y: 40, scale: 1, ...patch }];
          const text = JSON.stringify(file);
          const blob = new Blob([text], { type: 'application/json' });
          Object.defineProperty(blob, 'text', { value: async () => text });
          await fixture.componentInstance.openFile(blob);
          await settle();
          const alert = root.querySelector('[role="alert"]');
          expect(alert, `${kind} v${version}: ${JSON.stringify(patch)}`).not.toBeNull();
          expect(alert!.textContent).toContain('symbols[1]');
          expect(alert!.textContent).toContain(diagnostic);
          expect(store.project).toBe(project);
          expect(serializeProject(project)).toBe(before);
          expect([store.canUndo(), store.canRedo(), store.documentRevision()]).toEqual([undo, redo, revision]);
        }
      }
    }
  }, 120000);
});
