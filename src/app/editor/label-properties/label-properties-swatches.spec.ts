import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Point } from '../../map/coordinates';
import { createMapProject } from '../../map/map-project';
import { LABEL_COLORS, LABEL_COLOR_CATALOG, type PlacedLabel } from '../../map/labels';
import { EditorStore, type LabelEditing } from '../editor-store';
import type { ToolId } from '../tools';
import { LabelProperties } from './label-properties';

/**
 * C2: the Colour control of the label Properties panel is a group of native radio swatches inside
 * fieldset#label-color (one per LABEL_COLOR_CATALOG entry, in catalog order). LabelProperties is
 * mounted alone with a real EditorStore.
 *
 * Every test starts with group(), which asserts that the fieldset and its six catalog-ordered radios
 * exist, so each test fails while the swatches are missing (also the absence and theme tests).
 * jsdom does not move radio selection on arrow keys, so a choice is driven the way a click would
 * drive it: set .checked = true on the target radio, then dispatch a bubbling 'change' event.
 */
async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

const tid = (id: string): ToolId => id as unknown as ToolId;
const pt = (x: number, y: number): Point => ({ x, y });

function seedLabel(text: string, x: number, y: number, color: string): PlacedLabel {
  return {
    text,
    x,
    y,
    size: 32,
    font: 'serif',
    bold: false,
    italic: false,
    color: color as PlacedLabel['color'],
    halo: true,
    letterSpacing: 0,
  };
}

describe('LabelProperties colour swatches (mounted alone)', () => {
  let fixture: ComponentFixture<LabelProperties>;
  let store: EditorStore;
  let ed: LabelEditing;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LabelProperties],
      providers: [EditorStore],
    }).compileComponents();
    fixture = TestBed.createComponent(LabelProperties);
    store = TestBed.inject(EditorStore);
    ed = store as unknown as LabelEditing;
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** The colour group; asserts that it is the one fieldset#label-color with the six catalog radios in order. */
  function group(): HTMLElement {
    const found = Array.from(root.querySelectorAll<HTMLElement>('#label-color'));
    expect(found.length, 'exactly one #label-color').toBe(1);
    expect(found[0].tagName).toBe('FIELDSET');
    const values = Array.from(found[0].querySelectorAll<HTMLInputElement>('input[type="radio"]')).map((r) => r.value);
    expect(values).toEqual([...LABEL_COLORS]);
    return found[0];
  }

  function swatches(): HTMLInputElement[] {
    return Array.from(group().querySelectorAll<HTMLInputElement>('input[type="radio"]'));
  }

  function swatch(id: string): HTMLInputElement {
    const found = swatches().filter((r) => r.value === id);
    expect(found.length, `one ${id} swatch`).toBe(1);
    return found[0];
  }

  function checkedValues(): string[] {
    return swatches()
      .filter((r) => r.checked)
      .map((r) => r.value);
  }

  /** Chooses a swatch the way a click does: check it, then fire a bubbling change. */
  function choose(id: string): void {
    const radio = swatch(id);
    radio.checked = true;
    radio.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function selectSeeded(color: string): void {
    store.project.labels.push(seedLabel('Port', 500, 500, color));
    store.selectTool(tid('select-label'));
    ed.selectLabelAt(pt(500, 500));
    ed.endLabelDrag();
    expect(ed.selectedLabelIndex()).toBe(store.project.labels.length - 1);
    expect(store.canUndo()).toBe(false);
  }

  it('renders the Colour group as one fieldset with a Colour legend first and no select', async () => {
    store.selectTool(tid('add-label'));
    await settle(fixture);
    const g = group();
    const legend = g.firstElementChild;
    expect(legend?.tagName).toBe('LEGEND');
    expect((legend?.textContent ?? '').trim()).toBe('Colour');
    expect(root.querySelectorAll('select#label-color').length).toBe(0);
  });

  it('renders one swatch per catalog colour in catalog order, each id once', async () => {
    store.selectTool(tid('add-label'));
    await settle(fixture);
    const values = swatches().map((r) => r.value);
    expect(values).toEqual(LABEL_COLOR_CATALOG.map((e) => e.id));
    expect(new Set(values).size).toBe(values.length);
  });

  it('makes the swatches one single-choice group by a shared name used by no other input', async () => {
    store.selectTool(tid('add-label'));
    await settle(fixture);
    const radios = swatches();
    const name = radios[0].getAttribute('name') ?? '';
    expect(name).not.toBe('');
    for (const r of radios) expect(r.getAttribute('name')).toBe(name);
    const sharing = Array.from(root.querySelectorAll<HTMLInputElement>('input')).filter(
      (i) => i.getAttribute('name') === name,
    );
    expect(sharing.length).toBe(radios.length);
    for (const i of sharing) expect(group().contains(i)).toBe(true);

    swatch('sepia').checked = true;
    expect(checkedValues()).toEqual(['sepia']);
    swatch('white').checked = true;
    expect(checkedValues()).toEqual(['white']);
  });

  it('names every swatch by its colour for assistive technology and as a tooltip, with no layer or visibility names', async () => {
    store.selectTool(tid('add-label'));
    await settle(fixture);
    swatches().forEach((r, i) => {
      const entry = LABEL_COLOR_CATALOG[i];
      expect(r.getAttribute('aria-label')).toBe(entry.label);
      expect(r.getAttribute('title')).toBe(entry.label);
    });
    expect(LABEL_COLOR_CATALOG.map((e) => e.label)).toEqual(['Ink', 'Sepia', 'Red', 'Blue', 'Green', 'White']);
    for (const el of Array.from(root.querySelectorAll('*'))) {
      for (const attr of ['aria-label', 'data-testid', 'title']) {
        expect(el.getAttribute(attr) ?? '', attr).not.toMatch(/layer|visib/i);
      }
    }
  });

  it('shows each catalog fill and halo through --swatch-fill and --swatch-halo', async () => {
    store.selectTool(tid('add-label'));
    await settle(fixture);
    swatches().forEach((r, i) => {
      const entry = LABEL_COLOR_CATALOG[i];
      expect(r.style.getPropertyValue('--swatch-fill'), `${entry.id} fill`).toBe(entry.fill);
      expect(r.style.getPropertyValue('--swatch-halo'), `${entry.id} halo`).toBe(entry.halo);
    });
  });

  it('keeps the catalog colours in every theme', async () => {
    store.selectTool(tid('add-label'));
    await settle(fixture);
    for (const theme of ['parchment', 'monochrome']) {
      expect(store.setTheme(theme)).toBe(true);
      await settle(fixture);
      swatches().forEach((r, i) => {
        const entry = LABEL_COLOR_CATALOG[i];
        expect(r.style.getPropertyValue('--swatch-fill'), `${theme} ${entry.id} fill`).toBe(entry.fill);
        expect(r.style.getPropertyValue('--swatch-halo'), `${theme} ${entry.id} halo`).toBe(entry.halo);
      });
    }
  });

  it('checks only the store colour on a fresh store and follows setLabelColor', async () => {
    store.selectTool(tid('add-label'));
    await settle(fixture);
    expect(checkedValues()).toEqual(['ink']);
    ed.setLabelColor('green');
    await settle(fixture);
    expect(checkedValues()).toEqual(['green']);
  });

  it('checks only the colour of a label selected through the store without any DOM input', async () => {
    store.project.labels.push(seedLabel('Port', 500, 500, 'red'));
    store.selectTool(tid('select-label'));
    ed.selectLabelAt(pt(500, 500));
    ed.endLabelDrag();
    await settle(fixture);
    expect(checkedValues()).toEqual(['red']);
  });

  it('sets only the next Add label colour when no label is selected', async () => {
    store.selectTool(tid('add-label'));
    await settle(fixture);
    const before = JSON.stringify(store.project.labels);
    choose('blue');
    await settle(fixture);
    expect(ed.labelColor()).toBe('blue');
    expect(JSON.stringify(store.project.labels)).toBe(before);
    expect(store.canUndo()).toBe(false);
    expect(checkedValues()).toEqual(['blue']);
    ed.placeLabel(pt(600, 600));
    expect(store.project.labels.length).toBe(1);
    expect(store.project.labels[0].color).toBe('blue');
  });

  it('edits the selected label colour as one undo step and adds none for the same value again', async () => {
    selectSeeded('ink');
    await settle(fixture);
    choose('green');
    await settle(fixture);
    expect(store.project.labels[0].color).toBe('green');
    expect(store.canUndo()).toBe(true);
    choose('green');
    await settle(fixture);
    expect(store.project.labels[0].color).toBe('green');
    expect(checkedValues()).toEqual(['green']);
    store.undo();
    expect(store.project.labels[0].color).toBe('ink');
    expect(store.canUndo()).toBe(false);
  });

  it('leaves exactly the store colour checked when the store keeps its value', async () => {
    store.selectTool(tid('add-label'));
    await settle(fixture);
    const spy = vi.spyOn(ed, 'setLabelColor').mockImplementation(() => undefined);
    choose('red');
    await settle(fixture);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(ed.labelColor()).toBe('ink');
    expect(checkedValues()).toEqual([ed.labelColor()]);
  });

  it('keeps the chosen colour across New', async () => {
    ed.setLabelColor('blue');
    await settle(fixture);
    expect(checkedValues()).toEqual(['blue']);
    store.newProject();
    await settle(fixture);
    expect(ed.labelColor()).toBe('blue');
    expect(checkedValues()).toEqual(['blue']);
  });

  it('keeps the chosen colour across Open', async () => {
    ed.setLabelColor('blue');
    await settle(fixture);
    expect(checkedValues()).toEqual(['blue']);
    store.loadProject(createMapProject({ width: 256, height: 256 }));
    await settle(fixture);
    expect(ed.labelColor()).toBe('blue');
    expect(checkedValues()).toEqual(['blue']);
  });

  it('puts no role attribute, button or alert inside the Colour group', async () => {
    store.selectTool(tid('add-label'));
    await settle(fixture);
    const g = group();
    expect(swatches().map((r) => r.value)).toEqual(LABEL_COLOR_CATALOG.map((e) => e.id));
    expect(g.querySelectorAll('[role]').length).toBe(0);
    expect(g.querySelectorAll('button').length).toBe(0);
    expect(g.querySelectorAll('[role="alert"]').length).toBe(0);
  });
});
