import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import type { PlacedPath } from '../../map/paths';
import { serializeProject } from '../../map/project-file';
import { mapThemePalette } from '../../map/themes';
import { EditorStore } from '../editor-store';
import { Toolbar } from './toolbar';

interface StyledPath extends PlacedPath { color?: string; lineStyle?: 'double' | 'dotted' }

describe('W3 native path properties and Open', () => {
  let fixture: ComponentFixture<Toolbar>, store: EditorStore, root: HTMLElement;
  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [Toolbar], providers: [EditorStore] }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.selectTool('draw-path');
    store.selectPathKind('road');
    fixture = TestBed.createComponent(Toolbar);
    root = fixture.nativeElement as HTMLElement;
    await settle();
  });
  afterEach(() => {
    fixture.destroy();
    TestBed.resetTestingModule();
  });
  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  function properties(): HTMLElement {
    const panel = root.querySelector<HTMLElement>('aside[aria-label="Properties"]');
    expect(panel).not.toBeNull();
    expect(panel!.textContent).toContain('Path kind');
    return panel!;
  }
  function labelled(name: string): HTMLInputElement | HTMLSelectElement | null {
    const panel = properties();
    const labels = [...panel.querySelectorAll('label')];
    const label = labels.find((el) => {
      const copy = el.cloneNode(true) as HTMLLabelElement;
      copy.querySelectorAll('input,select').forEach((child) => child.remove());
      return copy.textContent?.trim() === name;
    });
    const control = label?.control ?? panel.querySelector(`[aria-label="${name}"]`);
    if (!(control instanceof HTMLInputElement || control instanceof HTMLSelectElement)) return null;
    for (let node: Element | null = control; node; node = node.parentElement) {
      if (node.hasAttribute('hidden') || getComputedStyle(node).display === 'none') return null;
    }
    return control;
  }
  function select(name: string): HTMLSelectElement {
    const control = labelled(name);
    expect(control, `${name} is a labelled native select`).toBeInstanceOf(HTMLSelectElement);
    return control as HTMLSelectElement;
  }
  async function choose(name: string, title: string): Promise<void> {
    const control = select(name);
    const option = [...control.options].find((o) => o.textContent?.trim() === title);
    expect(option, `${name} offers ${title}`).toBeDefined();
    control.value = option!.value;
    control.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
  }
  function picker(): HTMLInputElement {
    const inputs = [...properties().querySelectorAll<HTMLInputElement>('input[type="color"]')];
    expect(inputs).toHaveLength(1);
    const input = inputs[0];
    expect(input.labels?.length, 'native colour picker has an accessible label').toBeGreaterThan(0);
    return input;
  }
  function selectedPath(): StyledPath {
    const path: StyledPath = { kind: 'road', width: 2.5, geometry: 'linear', color: '#123456', lineStyle: 'double',
      points: [{ x: 100, y: 100 }, { x: 300, y: 100 }] };
    store.project.paths.push(path);
    store.selectTool('select-path');
    store.selectPathAt({ x: 200, y: 100 });
    store.endPathDrag();
    return structuredClone(path);
  }

  it('W3 Properties offer native styles and conditional custom colour without editing on reveal or selection', async () => {
    expect([...select('Colour').options].map((o) => o.textContent?.trim())).toEqual(['Theme colour', 'Custom']);
    expect(select('Colour').selectedOptions[0].textContent?.trim()).toBe('Theme colour');
    expect([...select('Line style').options].map((o) => o.textContent?.trim()))
      .toEqual(['Solid', 'Dashed', 'Dotted', 'Slashes', 'Double']);
    expect(select('Line style').selectedOptions[0].textContent?.trim()).toBe('Solid');
    expect(labelled('Path width')).toBeInstanceOf(HTMLInputElement);
    expect(properties().querySelector('input[type="color"]')).toBeNull();
    await choose('Colour', 'Custom');
    expect(picker().value).toBe(mapThemePalette('coloured').road);
    expect(store.canUndo()).toBe(false);
    await choose('Colour', 'Theme colour');
    expect(properties().querySelector('input[type="color"]')).toBeNull();
    await choose('Path kind', 'Sea route');
    expect(select('Line style').selectedOptions[0].textContent?.trim()).toBe('Dashed');
    await choose('Path kind', 'River');
    expect(labelled('Line style')).toBeNull();
    expect(select('Colour')).toBeDefined();
    expect(properties().querySelectorAll('button,input[type="checkbox"]')).toHaveLength(0);
    expect(store.canUndo()).toBe(false);
    const original = selectedPath();
    await settle();
    expect(select('Colour').selectedOptions[0].textContent?.trim()).toBe('Custom');
    expect(picker().value).toBe(original.color);
    expect(select('Line style').selectedOptions[0].textContent?.trim()).toBe('Double');
    expect(store.canUndo()).toBe(false);
    const color = picker();
    color.value = '#654321';
    color.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    expect(store.project.paths).toEqual([original]);
    expect(store.canUndo()).toBe(false);
    color.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(store.project.paths[0]).toEqual({ ...original, color: '#654321' });
    expect(store.project.paths[0].width).toBe(original.width);
    await choose('Colour', 'Theme colour');
    expect(properties().querySelector('input[type="color"]')).toBeNull();
    expect(store.project.paths[0]).not.toHaveProperty('color');
    store.undo();
    await settle();
    expect(store.project.paths[0]).toEqual({ ...original, color: '#654321' });
    store.selectTool('erase-path');
    await settle();
    expect(properties().textContent).toContain('Path kind');
    expect(labelled('Colour')).toBeNull();
    expect(labelled('Line style')).toBeNull();
    expect(properties().querySelectorAll('button,input[type="checkbox"]')).toHaveLength(0);
  });

  it('W3 Open rejects indexed invalid style and colour fields without replacing the active map', async () => {
    const original = store.project;
    const before = serializeProject(original);
    const base = JSON.parse(serializeProject(createMapProject({ width: 64, height: 64 }))) as {
      paths: Record<string, unknown>[];
    };
    const path = { kind: 'road', width: 4, points: [{ x: 10, y: 10 }, { x: 40, y: 10 }] };
    const invalid: { field: string; value: unknown; kind?: string }[] = [
      ...[null, 1, {}, '', 'red', '#abc', '#12345678', '#gg1234', ' #123456', '#123456 ']
        .map((value) => ({ field: 'color', value })),
      ...[null, 1, {}, '', 'SOLID', 'unknown'].map((value) => ({ field: 'lineStyle', value })),
      ...['solid', 'dashed', 'dotted', 'slashes', 'double'].map((value) => ({ field: 'lineStyle', value, kind: 'river' })),
      { field: 'unsupported', value: true },
      { field: 'width', value: 0 },
    ];
    for (const bad of invalid) {
      base.paths = [path, { ...path, kind: bad.kind ?? 'road', [bad.field]: bad.value }];
      const text = JSON.stringify(base);
      const blob = new Blob([text], { type: 'application/json' });
      Object.defineProperty(blob, 'text', { value: async () => text });
      await fixture.componentInstance.openFile(blob);
      await settle();
      const message = fixture.componentInstance.message();
      expect(message).toContain('Could not open file');
      expect(message, `${bad.field}=${JSON.stringify(bad.value)}`).toContain(`paths[1]${bad.field === 'unsupported' ? '' : `.${bad.field}`}`);
      if (bad.field === 'unsupported') expect(message).toContain('"unsupported"');
      expect(store.project).toBe(original);
      expect(serializeProject(store.project)).toBe(before);
    }
  });
});
