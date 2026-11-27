import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { REGION_COLOR_CATALOG, type PlacedRegion } from '../../map/regions';
import { EditorStore } from '../editor-store';
import { Toolbar } from '../toolbar/toolbar';
import { MapEditor } from './map-editor';

type NativeField = HTMLInputElement | HTMLSelectElement;

function region(extra: object = {}): PlacedRegion {
  return Object.assign({
    kind: 'region' as const, color: 'violet' as const, borderStyle: 'solid' as const,
    points: [{ x: 12, y: 12 }, { x: 116, y: 12 }, { x: 116, y: 116 }, { x: 12, y: 116 }],
  }, extra);
}

describe('RG1 mounted region Properties', () => {
  let fixture: ComponentFixture<MapEditor>;
  let root: HTMLElement;
  let store: EditorStore;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    root = fixture.nativeElement as HTMLElement;
    store = fixture.debugElement.injector.get(EditorStore);
    store.loadProject(createMapProject({ width: 256, height: 128 }));
  });

  afterEach(() => {
    fixture.destroy();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function properties(): HTMLElement {
    const panel = root.querySelector<HTMLElement>('aside[aria-label="Properties"]');
    expect(panel).not.toBeNull();
    return panel!;
  }

  function field(label: RegExp): NativeField {
    const element = Array.from(properties().querySelectorAll<HTMLLabelElement>('label'))
      .find((entry) => label.test(entry.textContent?.trim() ?? ''))?.control;
    expect(element, `labelled ${String(label)} control`).toBeDefined();
    expect(element instanceof HTMLSelectElement || element instanceof HTMLInputElement).toBe(true);
    return element as NativeField;
  }

  async function change(control: NativeField, value: string): Promise<void> {
    control.value = value;
    control.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
  }

  async function mode(label: RegExp, custom: boolean): Promise<void> {
    const control = field(label);
    expect(control).toBeInstanceOf(HTMLSelectElement);
    const option = Array.from((control as HTMLSelectElement).options)
      .find((entry) => custom ? /^custom$/i.test(entry.textContent?.trim() ?? '') : !/^custom$/i.test(entry.textContent?.trim() ?? ''));
    expect(option).toBeDefined();
    await change(control, option!.value);
  }

  function picker(which: 'border' | 'fill', expectedValue?: string): HTMLInputElement {
    const inputs = Array.from(properties().querySelectorAll<HTMLInputElement>('input[type="color"]'));
    const input = inputs.find((control) => Array.from(control.labels ?? []).some((label) =>
        new RegExp(which, 'i').test(label.textContent ?? '')) ||
        new RegExp(which, 'i').test(control.getAttribute('aria-label') ?? '')) ??
      inputs.find((control) => expectedValue !== undefined && control.value === expectedValue) ??
      (inputs.length === 1 ? inputs[0] : undefined);
    expect(input, `labelled native ${which} colour picker`).toBeDefined();
    expect((input!.labels?.length ?? 0) > 0 || !!input!.getAttribute('aria-label')).toBe(true);
    return input!;
  }

  async function select(index: number): Promise<void> {
    store.selectTool('select-region');
    expect(store.goToPlace({ kind: 'region', item: store.project.regions[index] })).toBe('selected');
    await settle();
  }

  it('RG1 mounts native drawing controls and commits validated selected values without picker history', async () => {
    store.selectTool('draw-region');
    for (let turn = 0; turn < 30; turn++) {
      await settle();
      if (properties().querySelector('app-region-properties')) break;
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    const borders = field(/^border style$/i);
    expect(borders).toBeInstanceOf(HTMLSelectElement);
    expect(Array.from((borders as HTMLSelectElement).options).map((option) => option.textContent?.trim()))
      .toEqual(expect.arrayContaining(['Solid', 'Dashed', 'Dotted', 'Dash-dot', 'None']));
    expect(borders.value).toBe('solid');
    expect(field(/^border width(?: \(.*\))?$/i)).toMatchObject({ type: 'number', value: '2' });
    expect(field(/^fill opacity(?: \(.*\)| ?%)?$/i).value).toBe('20');
    expect(field(/^border colou?r$/i)).toBeInstanceOf(HTMLSelectElement);
    expect(field(/^fill colou?r$/i)).toBeInstanceOf(HTMLSelectElement);
    const nativePalette = properties().querySelector<HTMLInputElement>('input[type="radio"][value="violet"]');
    expect(nativePalette?.checked).toBe(true);
    const regionPanel = properties().querySelector('app-region-properties');
    expect(regionPanel).not.toBeNull();
    expect(regionPanel!.querySelector('input[type="checkbox"], button')).toBeNull();
    expect(store.draftRegion()).toBeNull();
    expect(store.documentDirty()).toBe(false);
    expect(store.canUndo()).toBe(false);

    await mode(/^border colou?r$/i, true);
    const revealedBorder = picker('border');
    const initialBorder = revealedBorder.value;
    await change(revealedBorder, initialBorder);
    await mode(/^border colou?r$/i, false);
    await mode(/^fill colou?r$/i, true);
    const revealedFill = picker('fill');
    await change(revealedFill, revealedFill.value);
    expect(store.documentDirty()).toBe(false);
    expect(store.canUndo()).toBe(false);

    store.project.regions.push(region(), region({
      borderStyle: 'dotted', borderColor: '#192ab3', fillColor: '#e53572', borderWidth: 3.125, fillOpacity: 12.5,
      points: region().points.map((point) => ({ x: point.x + 128, y: point.y })),
    }));
    await select(1);
    expect(field(/^border style$/i).value).toBe('dotted');
    expect(field(/^border width(?: \(.*\))?$/i).value).toBe('3.125');
    expect(field(/^fill opacity(?: \(.*\)| ?%)?$/i).value).toBe('12.5');
    expect(picker('border', '#192ab3').value).toBe('#192ab3');
    expect(picker('fill', '#e53572').value).toBe('#e53572');
    await select(0);
    expect(field(/^border style$/i).value).toBe('solid');
    expect(field(/^border width(?: \(.*\))?$/i).value).toBe('2');
    expect(properties().querySelector('app-region-properties')).not.toBeNull();
    expect(properties().querySelector('app-region-properties input[type="color"]')).toBeNull();
    const beforeReveal = serializeProject(store.project), revision = store.documentRevision();
    await mode(/^border colou?r$/i, true);
    await change(picker('border'), picker('border').value);
    expect(serializeProject(store.project)).toBe(beforeReveal);
    expect(store.documentRevision()).toBe(revision);
    expect(store.canUndo()).toBe(false);
    await change(picker('border'), '#248a17');
    expect(store.project.regions[0]).toHaveProperty('borderColor', '#248a17');
    store.undo();
    expect(store.canUndo()).toBe(false);
    await select(0);
    expect(store.project.regions[0]).not.toHaveProperty('borderColor');
    store.redo();
    await select(0);
    expect(picker('border').value).toBe('#248a17');
    await mode(/^fill colou?r$/i, true);
    await change(picker('fill', REGION_COLOR_CATALOG.find((color) => color.id === 'violet')!.fill.toLowerCase()), '#1259a3');
    await mode(/^border colou?r$/i, false);
    expect(store.project.regions[0]).not.toHaveProperty('borderColor');
    expect(store.project.regions[0]).toHaveProperty('fillColor', '#1259a3');
    await mode(/^fill colou?r$/i, false);
    expect(store.project.regions[0]).not.toHaveProperty('fillColor');

    for (const [label, accepted, invalid] of [
      [/^border width(?: \(.*\))?$/i, ['1', '32', '3.125'], ['', 'bad', '0', '32.1']],
      [/^fill opacity(?: \(.*\)| ?%)?$/i, ['0', '100', '12.5'], ['', 'bad', '-0.1', '100.1']],
    ] as const) {
      for (const value of accepted) {
        await change(field(label), value);
        expect(field(label).value).toBe(value);
      }
      const before = serializeProject(store.project), validRevision = store.documentRevision();
      for (const value of invalid) {
        await change(field(label), value);
        expect(field(label).value).toBe(accepted[accepted.length - 1]);
        expect(serializeProject(store.project)).toBe(before);
        expect(store.documentRevision()).toBe(validRevision);
      }
    }

    const project = store.project, beforeOpen = serializeProject(project);
    const file = JSON.parse(beforeOpen);
    file.regions[0].borderWidth = 0.5;
    const text = JSON.stringify(file);
    const blob = new Blob([text], { type: 'application/json' });
    Object.defineProperty(blob, 'text', { value: async () => text });
    await fixture.debugElement.query(By.directive(Toolbar)).injector.get(Toolbar).openFile(blob);
    await settle();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('regions[0].borderWidth');
    expect(store.project).toBe(project);
    expect(serializeProject(store.project)).toBe(beforeOpen);
    store.undo();
    await select(0);
    expect(field(/^fill opacity(?: \(.*\)| ?%)?$/i).value).toBe('100');
    store.redo();
    await select(0);
    expect(field(/^fill opacity(?: \(.*\)| ?%)?$/i).value).toBe('12.5');
  });
});
